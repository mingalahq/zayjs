import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import type { ZayHonoEnv } from "#rbac/middleware";

export interface RequestContextOptions {
  logRequests?: boolean;
}

function resolveHttpLogLevel(status: number): "error" | "warn" | "info" {
  if (status >= 500) {
    return "error";
  }

  if (status >= 400) {
    return "warn";
  }

  return "info";
}

export function createRequestContextMiddleware(
  options: RequestContextOptions = {},
): MiddlewareHandler<ZayHonoEnv> {
  const shouldLog = options.logRequests ?? false;

  return async (c, next) => {
    const incomingId = c.req.header("x-request-id")?.trim();
    const requestId =
      incomingId && incomingId.length <= 128
        ? incomingId
        : `req_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

    c.set("requestId", requestId);
    c.set("apiKey", null);
    c.set("scopedSalesChannelIds", null);

    const startedAt = Date.now();
    await next();

    c.header("X-Request-Id", requestId);

    if (shouldLog) {
      const principal = c.get("principal");
      const authUser = c.get("authUser");
      const durationMs = Date.now() - startedAt;
      const status = c.res.status;
      const entry = {
        level: resolveHttpLogLevel(status),
        requestId,
        method: c.req.method,
        path: c.req.path,
        status,
        durationMs,
        actor: principal?.email ?? authUser?.email ?? null,
        timestamp: new Date().toISOString(),
      };
      console.info(JSON.stringify(entry));
    }
  };
}
