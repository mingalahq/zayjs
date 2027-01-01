import type { MiddlewareHandler } from "hono";
import { UnauthorizedError } from "#http/utils";
import type { ZayHonoEnv } from "#rbac/middleware";

/**
 * Ensures an authenticated storefront customer (`authUser`) is present on the Hono context.
 * Mirrors `requirePermission(...)` on admin routes so store handlers never duplicate 401 guards.
 */
export function requireCustomerAuth(message = "Sign in required"): MiddlewareHandler<ZayHonoEnv> {
  return async (c, next) => {
    if (!c.get("authUser")) {
      throw new UnauthorizedError(message);
    }

    await next();
  };
}
