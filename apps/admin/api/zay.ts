import type { IncomingMessage, ServerResponse } from "node:http";
import { buildOriginUrl, loadProxyEnv, PORTS } from "@zay/config";

const DEFAULT_SERVER_URL = buildOriginUrl(PORTS.server);
const INTERNAL_PARSE_BASE = "https://zay.internal";
const MAX_PROXY_BODY_BYTES = 5 * 1024 * 1024;
const INTERNAL_PATH_QUERY_PARAM = "__zayPath";

const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "authorization",
  "content-type",
  "cookie",
  "idempotency-key",
  "if-none-match",
  "origin",
  "referer",
  "user-agent",
  "x-request-id",
] as const;

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function hasTraversalSegment(segments: readonly string[]): boolean {
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || segment.includes("\\")) {
      return true;
    }

    if (segment.includes("%2e") || segment.includes("%2E")) {
      return true;
    }
  }

  return false;
}

export function isAllowedAdminProxyPath(segments: readonly string[]): boolean {
  if (segments.length === 0 || hasTraversalSegment(segments)) {
    return false;
  }

  const [first, second] = segments;

  if (first === "admin" || first === "uploads") {
    return true;
  }

  if (first === "auth" && (second === "admin" || second === "accept-invite")) {
    return true;
  }

  return false;
}

export function extractAdminProxyTarget(rawUrl: string): {
  segments: string[];
  search: string;
} {
  const parsedUrl = new URL(rawUrl, INTERNAL_PARSE_BASE);
  const rewrittenPath = parsedUrl.searchParams.get(INTERNAL_PATH_QUERY_PARAM);

  parsedUrl.searchParams.delete(INTERNAL_PATH_QUERY_PARAM);

  const rawPath =
    rewrittenPath !== null ? rewrittenPath : parsedUrl.pathname.replace(/^\/api\/zay\/?/, "");

  const segments = rawPath
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });

  const search = parsedUrl.searchParams.toString();

  return {
    segments,
    search: search ? `?${search}` : "",
  };
}

export function rewriteAdminSetCookie(rawCookie: string, isHttps: boolean): string {
  const parts = rawCookie
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return rawCookie;
  }

  const [nameValue, ...attrs] = parts;

  if (!nameValue) {
    return rawCookie;
  }

  const rewritten: string[] = [nameValue];
  let hasSameSite = false;
  let hasPath = false;

  for (const attr of attrs) {
    const lower = attr.toLowerCase();

    if (lower.startsWith("domain=")) {
      continue;
    }

    if (lower === "secure") {
      if (isHttps) {
        rewritten.push("Secure");
      }

      continue;
    }

    if (lower.startsWith("samesite=")) {
      hasSameSite = true;
      rewritten.push("SameSite=Lax");
      continue;
    }

    if (lower.startsWith("path=")) {
      hasPath = true;
      rewritten.push("Path=/");
      continue;
    }

    rewritten.push(attr);
  }

  if (!hasPath) {
    rewritten.push("Path=/");
  }

  if (!hasSameSite) {
    rewritten.push("SameSite=Lax");
  }

  return rewritten.join("; ");
}

function resolveUpstreamBaseUrl(serverUrl?: string): string {
  return (serverUrl || DEFAULT_SERVER_URL).replace(/\/+$/, "");
}

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);

      totalBytes += buf.byteLength;

      if (totalBytes > MAX_PROXY_BODY_BYTES) {
        req.destroy();
        reject(new Error("PAYLOAD_TOO_LARGE"));
        return;
      }

      chunks.push(buf);
    });

    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJsonError(res: ServerResponse, status: number, code: string, message: string): void {
  const payload = JSON.stringify({ error: { code, message } });

  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(payload);
}

function buildForwardedHeaders(
  req: IncomingMessage,
  proxyEnv: ReturnType<typeof loadProxyEnv>,
  isHttps: boolean,
): Headers {
  const host = req.headers.host ?? "localhost";
  const requestOrigin = `${isHttps ? "https" : "http"}://${host}`;
  const headers = new Headers();

  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers[name];

    if (typeof value === "string" && value.length > 0) {
      headers.set(name, value);
    } else if (Array.isArray(value) && value.length > 0) {
      headers.set(name, value.join(", "));
    }
  }

  if (!headers.has("origin")) {
    headers.set("origin", requestOrigin);
  }

  const trustedHeaderValue = proxyEnv.trustProxyIpHeader
    ? req.headers[proxyEnv.trustProxyIpHeader]
    : undefined;
  const trustedHeaderIp =
    typeof trustedHeaderValue === "string" ? trustedHeaderValue.split(",")[0]?.trim() : undefined;
  const forwardedClientIp = trustedHeaderIp || req.socket?.remoteAddress?.trim();

  if (forwardedClientIp) {
    const existingXff =
      typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"].trim()
        : "";
    headers.set(
      "x-forwarded-for",
      existingXff ? `${existingXff}, ${forwardedClientIp}` : forwardedClientIp,
    );
  }

  return headers;
}

async function readProxyRequestBody(
  req: IncomingMessage,
  method: string,
): Promise<{ body?: BodyInit; error?: { status: number; code: string; message: string } }> {
  if (method === "GET" || method === "HEAD") {
    return {};
  }

  const rawContentLength = req.headers["content-length"];
  const declaredLength = typeof rawContentLength === "string" ? Number(rawContentLength) : 0;

  if (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_BODY_BYTES) {
    return {
      error: {
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds maximum allowed size.",
      },
    };
  }

  try {
    const buf = await readRequestBody(req);

    return buf.byteLength > 0 ? { body: new Uint8Array(buf) } : {};
  } catch (err) {
    if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
      return {
        error: {
          status: 413,
          code: "PAYLOAD_TOO_LARGE",
          message: "Request body exceeds maximum allowed size.",
        },
      };
    }

    return {
      error: {
        status: 400,
        code: "BAD_REQUEST",
        message: "Unable to read request body.",
      },
    };
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { segments, search } = extractAdminProxyTarget(req.url ?? "/");

  if (!isAllowedAdminProxyPath(segments)) {
    sendJsonError(res, 404, "NOT_FOUND", "Endpoint is not exposed by the admin proxy.");
    return;
  }

  const proxyEnv = loadProxyEnv();
  const isHttps = proxyEnv.isProduction || req.headers["x-forwarded-proto"] === "https";
  const upstreamUrl = `${resolveUpstreamBaseUrl(proxyEnv.serverUrl)}/${segments.map(encodeURIComponent).join("/")}${search}`;
  const method = (req.method ?? "GET").toUpperCase();
  const headers = buildForwardedHeaders(req, proxyEnv, isHttps);
  const bodyResult = await readProxyRequestBody(req, method);

  if (bodyResult.error) {
    sendJsonError(res, bodyResult.error.status, bodyResult.error.code, bodyResult.error.message);
    return;
  }

  const body = bodyResult.body;

  let upstreamRes: Response;

  try {
    upstreamRes = await fetch(upstreamUrl, {
      method,
      headers,
      body,
      redirect: "manual",
    });
  } catch {
    sendJsonError(res, 502, "BAD_GATEWAY", "Unable to reach ZayJS server.");
    return;
  }

  res.statusCode = upstreamRes.status;

  upstreamRes.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) {
      res.setHeader(key, value);
    }
  });

  const getSetCookie = (upstreamRes.headers as Headers & { getSetCookie?: () => string[] })
    .getSetCookie;

  let setCookies: string[] = [];

  if (typeof getSetCookie === "function") {
    setCookies = getSetCookie.call(upstreamRes.headers);
  } else {
    const singleCookie = upstreamRes.headers.get("set-cookie");

    if (singleCookie) {
      setCookies = [singleCookie];
    }
  }

  if (setCookies.length > 0) {
    res.setHeader(
      "set-cookie",
      setCookies.map((cookie) => rewriteAdminSetCookie(cookie, isHttps)),
    );
  }

  const responseBuffer = Buffer.from(await upstreamRes.arrayBuffer());

  res.end(responseBuffer);
}
