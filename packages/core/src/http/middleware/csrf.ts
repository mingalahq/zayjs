import { createCorsOriginResolver } from "@zay/config";
import { respond } from "@zay/module-sdk";
import type { MiddlewareHandler } from "hono";
import { MUTATING_METHODS } from "#http/utils";
import type { ZayHonoEnv } from "#rbac/middleware";

export interface CsrfOriginOptions {
  allowedOrigins: readonly string[];
  allowLanOrigins: boolean;
}

/**
 * Defense-in-depth CSRF guard for cookie-authenticated mutations.
 *
 * Skips safe methods and non-cookie requests (Bearer tokens, API keys).
 * For mutating requests carrying a `Cookie` header, verifies that `Origin`
 * (when present) belongs to the API's own origin or configured CORS allowlist,
 * and rejects `Sec-Fetch-Site: cross-site` unless the `Origin` is explicitly allowlisted.
 */
export function createCsrfOriginMiddleware(
  options: CsrfOriginOptions,
): MiddlewareHandler<ZayHonoEnv> {
  const resolveAllowedOrigin = createCorsOriginResolver(
    options.allowedOrigins,
    options.allowLanOrigins,
  );

  return async (c, next) => {
    if (!MUTATING_METHODS.has(c.req.method)) {
      await next();
      return;
    }

    const cookieHeader = c.req.header("cookie");
    const authHeader = c.req.header("authorization");

    if (!cookieHeader || authHeader) {
      await next();
      return;
    }

    const origin = c.req.header("origin")?.trim();
    const secFetchSite = c.req.header("sec-fetch-site")?.trim().toLowerCase();
    const requestOrigin = new URL(c.req.url).origin;

    const isAllowedOrigin = (candidate: string): boolean =>
      candidate === requestOrigin || Boolean(resolveAllowedOrigin(candidate));

    if (origin && !isAllowedOrigin(origin)) {
      return respond.error(c, {
        status: 403,
        code: "CSRF_ORIGIN_REJECTED",
        message: "Cross-site state-changing request rejected.",
      });
    }

    if (secFetchSite === "cross-site" && (!origin || !isAllowedOrigin(origin))) {
      return respond.error(c, {
        status: 403,
        code: "CSRF_ORIGIN_REJECTED",
        message: "Cross-site state-changing request rejected.",
      });
    }

    await next();
  };
}
