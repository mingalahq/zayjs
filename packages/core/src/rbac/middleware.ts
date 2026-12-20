import { respond } from "@zay/module-sdk";
import {
  type ApiKeyDTO,
  type PermissionString,
  type RbacPrincipal,
  type RbacServiceLike,
  ZAY_ERROR_CODES,
} from "@zay/types";
import type { MiddlewareHandler } from "hono";

export interface ZayHonoVariables {
  requestId: string;
  principal: RbacPrincipal | null;
  authUser: {
    id: string;
    email: string;
    name?: string;
    role?: string;
    emailVerified?: boolean;
  } | null;
  apiKey: ApiKeyDTO | null;
  scopedSalesChannelIds: string[] | null;
}

export interface ZayHonoEnv {
  Variables: ZayHonoVariables;
}

/**
 * Hono route guard enforcing Zay's Built-In RBAC Rule on every /admin/* endpoint.
 */
export function requirePermission(
  rbac: RbacServiceLike,
  permission: PermissionString,
): MiddlewareHandler<ZayHonoEnv> {
  return async (c, next) => {
    const principal = c.get("principal");

    if (!principal) {
      return respond.error(c, {
        status: 401,
        code: ZAY_ERROR_CODES.UNAUTHORIZED,
        message: "Authentication required for admin endpoint.",
        details: { requiredPermission: permission },
      });
    }

    if (!rbac.hasPermission(principal, permission)) {
      return respond.error(c, {
        status: 403,
        code: ZAY_ERROR_CODES.FORBIDDEN,
        message: `Missing required permission "${permission}".`,
        details: { requiredPermission: permission },
      });
    }

    await next();
  };
}
