import { loadProxyEnv } from "@zay/config/client";
import { type NextRequest, NextResponse } from "next/server";
import {
  getUpstreamServerUrl,
  isAllowedStoreProxyPath,
  rewriteUpstreamSetCookie,
} from "@/shared/api/proxy";

export const dynamic = "force-dynamic";

const MAX_PROXY_BODY_BYTES = 2 * 1024 * 1024;

const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "authorization",
  "content-type",
  "cookie",
  "idempotency-key",
  "origin",
  "referer",
  "x-order-token",
  "x-request-id",
] as const;

const FORWARDED_RESPONSE_HEADERS = [
  "content-type",
  "idempotency-replayed",
  "retry-after",
  "set-auth-token",
  "x-ratelimit-limit",
  "x-ratelimit-remaining",
  "x-ratelimit-reset",
  "x-request-id",
] as const;

function buildUpstreamHeaders(
  req: NextRequest,
  proxyEnv: ReturnType<typeof loadProxyEnv>,
): Headers {
  const upstreamHeaders = new Headers();

  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers.get(headerName);

    if (value) {
      upstreamHeaders.set(headerName, value);
    }
  }

  if (!upstreamHeaders.has("origin")) {
    upstreamHeaders.set("origin", req.nextUrl.origin);
  }

  const trustedClientIp = proxyEnv.trustProxyIpHeader
    ? req.headers.get(proxyEnv.trustProxyIpHeader)?.split(",")[0]?.trim()
    : undefined;

  if (trustedClientIp) {
    const existingXff = req.headers.get("x-forwarded-for")?.trim();
    upstreamHeaders.set(
      "x-forwarded-for",
      existingXff ? `${existingXff}, ${trustedClientIp}` : trustedClientIp,
    );
  }

  if (proxyEnv.publishableKey) {
    upstreamHeaders.set("x-publishable-api-key", proxyEnv.publishableKey);
  }

  return upstreamHeaders;
}

async function readBoundedProxyBody(
  req: NextRequest,
): Promise<{ body?: ArrayBuffer; tooLarge?: boolean }> {
  if (req.method === "GET" || req.method === "HEAD") {
    return {};
  }

  const contentLengthHeader = req.headers.get("content-length");

  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);

    if (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_BODY_BYTES) {
      return { tooLarge: true };
    }
  }

  if (!req.body) {
    return {};
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > MAX_PROXY_BODY_BYTES) {
        await reader.cancel();
        return { tooLarge: true };
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;

  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { body: merged.buffer };
}

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path: segments } = await context.params;

  if (!isAllowedStoreProxyPath(segments)) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Requested path is not allowed through the storefront proxy.",
        },
      },
      { status: 403 },
    );
  }

  const proxyEnv = loadProxyEnv();
  const upstreamBase = getUpstreamServerUrl().replace(/\/+$/, "");
  const encodedPath = segments.map((s) => encodeURIComponent(s)).join("/");
  const upstreamUrl = `${upstreamBase}/${encodedPath}${req.nextUrl.search}`;
  const upstreamHeaders = buildUpstreamHeaders(req, proxyEnv);
  const bodyResult = await readBoundedProxyBody(req);

  if (bodyResult.tooLarge) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "Request body exceeds maximum allowed size.",
        },
      },
      { status: 413 },
    );
  }

  const body = bodyResult.body;

  let upstreamRes: Response;

  try {
    upstreamRes = await fetch(upstreamUrl, {
      method: req.method,
      headers: upstreamHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === "TimeoutError";

    return NextResponse.json(
      {
        success: false,
        error: {
          code: isTimeout ? "GATEWAY_TIMEOUT" : "SERVICE_UNAVAILABLE",
          message: isTimeout
            ? "Upstream commerce server timed out."
            : "Unable to reach upstream commerce server.",
        },
      },
      { status: isTimeout ? 504 : 502 },
    );
  }

  const responseHeaders = new Headers();

  for (const headerName of FORWARDED_RESPONSE_HEADERS) {
    const value = upstreamRes.headers.get(headerName);

    if (value) {
      responseHeaders.set(headerName, value);
    }
  }

  const isHttps = proxyEnv.isProduction || req.nextUrl.protocol === "https:";
  const setCookies = upstreamRes.headers.getSetCookie?.() ?? [];

  for (const cookie of setCookies) {
    responseHeaders.append("set-cookie", rewriteUpstreamSetCookie(cookie, isHttps));
  }

  const resBody = upstreamRes.status === 204 ? null : await upstreamRes.arrayBuffer();

  return new NextResponse(resBody, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: responseHeaders,
  });
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
