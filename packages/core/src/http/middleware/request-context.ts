import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { type ZayLogger, zayLogger } from "#kernel/logger";
import type { ZayHonoEnv } from "#rbac/middleware";

export interface RequestContextOptions {
  logRequests?: boolean;
  logger?: ZayLogger;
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

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function createRequestContextMiddleware(
  options: RequestContextOptions = {},
): MiddlewareHandler<ZayHonoEnv> {
  const shouldLog = options.logRequests ?? false;
  const logger = options.logger ?? zayLogger;

  return async (c, next) => {
    const incomingId = c.req.header("x-request-id")?.trim();
    const requestId =
      incomingId && SAFE_REQUEST_ID_PATTERN.test(incomingId)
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
      const level = resolveHttpLogLevel(status);
      const entry = {
        level,
        requestId,
        method: c.req.method,
        path: c.req.path,
        status,
        durationMs,
        actor: principal?.email ?? authUser?.email ?? null,
        timestamp: new Date().toISOString(),
      };

      logger[level](JSON.stringify(entry));
    }
  };
}
