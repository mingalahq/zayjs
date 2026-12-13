import { respond } from "@zay/module-sdk";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ZayHonoEnv } from "#rbac/middleware";

export const securityHeadersMiddleware: MiddlewareHandler<ZayHonoEnv> = async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-XSS-Protection", "0");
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
