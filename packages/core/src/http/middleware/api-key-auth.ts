import type { LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import { HTTP_HEADERS, type PermissionString, ZAY_ERROR_CODES } from "@zay/types";
import type { MiddlewareHandler } from "hono";
import type { PlatformService } from "#modules/platform/platform-service";
import type { ZayHonoEnv } from "#rbac/middleware";

export interface PublishableKeyMiddlewareOptions {
  required?: boolean;
}

/**
 * Validates `x-publishable-api-key` on `/store/*` requests and resolves
 * linked Sales Channels via `apiKeySalesChannelLink`.
 * When `required` is false (default), missing keys pass through transparently,
 * while invalid or revoked keys are always rejected with 401.
 */
export function createPublishableKeyMiddleware(
  platformService: PlatformService,
  linkRegistry: LinkRegistry,
  options: PublishableKeyMiddlewareOptions = {},
): MiddlewareHandler<ZayHonoEnv> {
  const required = options.required ?? false;

  return async (c, next) => {
    const token = c.req.header(HTTP_HEADERS.PUBLISHABLE_API_KEY)?.trim();

    if (!token) {
      if (required && c.req.path !== "/health" && !c.req.path.endsWith("/health")) {
        return respond.error(c, {
          status: 401,
          code: ZAY_ERROR_CODES.PUBLISHABLE_KEY_REQUIRED,
          message: `A valid ${HTTP_HEADERS.PUBLISHABLE_API_KEY} header is required.`,
        });
      }

      await next();

      return;
    }

    const apiKey = await platformService.findApiKeyByToken(token);

    if (apiKey?.type !== "publishable" || apiKey.revokedAt) {
      return respond.error(c, {
        status: 401,
        code: ZAY_ERROR_CODES.INVALID_API_KEY,
        message: "Publishable API key is invalid or revoked.",
      });
    }

    c.set("apiKey", apiKey);

    const { map } = await linkRegistry.findLinkedIds("api_key", "sales_channel", [apiKey.id]);
    const linkedChannelIds = map.get(apiKey.id) ?? [];

    if (linkedChannelIds.length > 0) {
      c.set("scopedSalesChannelIds", linkedChannelIds);
    }

    await next();
  };
}

/**
 * Authenticates server-to-server admin requests carrying `Authorization: Bearer sk_zay_*`.
 */
export function createSecretKeyAuthMiddleware(
  platformService: PlatformService,
): MiddlewareHandler<ZayHonoEnv> {
  return async (c, next) => {
    if (!c.get("principal")) {
      const authHeader = c.req.header("authorization")?.trim();

      if (authHeader?.toLowerCase().startsWith("bearer ")) {
        const token = authHeader.slice(7).trim();

        if (token.startsWith("sk_zay_")) {
          const apiKey = await platformService.findApiKeyByToken(token);

          if (apiKey?.type !== "secret" || apiKey.revokedAt) {
            return respond.error(c, {
              status: 401,
              code: ZAY_ERROR_CODES.INVALID_API_KEY,
              message: "Secret API key is invalid or revoked.",
            });
          }

          c.set("apiKey", apiKey);
          const hasScopes = Boolean(apiKey.scopes && apiKey.scopes.length > 0);
          c.set("principal", {
            id: apiKey.id,
            email: `apikey:${apiKey.title}`,
            roles: hasScopes ? [] : ["super_admin"],
            directPermissions: hasScopes ? (apiKey.scopes as PermissionString[]) : undefined,
          });
        }
      }
    }

    await next();
  };
}
