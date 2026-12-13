import { type NextRequest, NextResponse } from "next/server";
import {
  getUpstreamServerUrl,
  isAllowedStoreProxyPath,
  rewriteUpstreamSetCookie,
} from "@/shared/api/proxy";

export const dynamic = "force-dynamic";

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

  const upstreamBase = getUpstreamServerUrl().replace(/\/+$/, "");
  const encodedPath = segments.map((s) => encodeURIComponent(s)).join("/");
  const upstreamUrl = `${upstreamBase}/${encodedPath}${req.nextUrl.search}`;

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

  const forwardedFor = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip");

  if (forwardedFor) {
    upstreamHeaders.set("x-forwarded-for", forwardedFor);
  }

  const publishableKey = process.env.ZAY_PUBLISHABLE_KEY?.trim();

  if (publishableKey) {
    upstreamHeaders.set("x-publishable-api-key", publishableKey);
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const body = hasBody ? await req.arrayBuffer() : undefined;

  let upstreamRes: Response;

  try {
    upstreamRes = await fetch(upstreamUrl, {
      method: req.method,
      headers: upstreamHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Unable to reach upstream commerce server.",
        },
      },
      { status: 502 },
    );
  }

  const responseHeaders = new Headers();

  for (const headerName of FORWARDED_RESPONSE_HEADERS) {
    const value = upstreamRes.headers.get(headerName);

    if (value) {
      responseHeaders.set(headerName, value);
    }
  }

  const forwardedProto = req.headers.get("x-forwarded-proto");
  const isHttps =
    forwardedProto === "https" || (!forwardedProto && req.nextUrl.protocol === "https:");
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
