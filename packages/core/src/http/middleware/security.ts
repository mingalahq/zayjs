import { loadProxyEnv } from "@zay/config";
import { respond } from "@zay/module-sdk";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ZayHonoEnv } from "#rbac/middleware";

export const securityHeadersMiddleware: MiddlewareHandler<ZayHonoEnv> = async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  c.header("X-XSS-Protection", "0");

  if (loadProxyEnv().isProduction) {
    c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
};

export function createBodyLimitMiddleware(
  maxBytes = 2 * 1024 * 1024,
): MiddlewareHandler<ZayHonoEnv> {
  return bodyLimit({
    maxSize: maxBytes,
    onError: (c) =>
      respond.error(c, {
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        message: `Request body exceeds maximum size of ${maxBytes} bytes.`,
      }),
  });
}
