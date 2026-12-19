import { apiKeySalesChannelLink, type LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { applyListQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import { syncApiKeyChannelsSchema } from "./schemas.js";
import type { PlatformService } from "./service.js";

export function createApiKeysAdminRouter(
  platformService: PlatformService,
  rbac: RbacServiceLike,
  linkRegistry?: LinkRegistry,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const rawKeys = await platformService.listApiKeys();
    const params = parsePagination(c);

    if (!linkRegistry || rawKeys.length === 0) {
      const api_keys = applyListQuery(rawKeys, params, {
        searchText: (key) =>
          `${key.title} ${key.redacted} ${key.type} ${key.revokedAt ? "revoked" : "active"}`,
        sortFields: {
          title: (key) => key.title,
          type: (key) => key.type,
          createdAt: (key) => key.createdAt,
          revokedAt: (key) => key.revokedAt,
        },
      });

      return respond.ok(c, { api_keys, count: api_keys.length });
    }

    const { map } = await linkRegistry.findLinkedIds(
      "api_key",
      "sales_channel",
      rawKeys.map((k) => k.id),
    );
    const allApiKeys = rawKeys.map((k) => ({
      ...k,
      salesChannelIds: map.get(k.id) ?? [],
    }));
    const api_keys = applyListQuery(allApiKeys, params, {
      searchText: (key) =>
        `${key.title} ${key.redacted} ${key.type} ${key.revokedAt ? "revoked" : "active"} ${key.salesChannelIds.join(" ")}`,
      sortFields: {
        title: (key) => key.title,
        type: (key) => key.type,
        createdAt: (key) => key.createdAt,
        revokedAt: (key) => key.revokedAt,
      },
    });

    return respond.ok(c, { api_keys, count: api_keys.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<{ title: string; type: "publishable" | "secret" }>(c);
    const principal = c.get("principal");
    const api_key = await platformService.createApiKey(body, principal?.email ?? principal?.id);

    return respond.created(c, { api_key });
  });

  router.post("/:id/revoke", requirePermission(rbac, "settings:manage"), async (c) => {
    const api_key = await platformService.revokeApiKey(c.req.param("id"));

    if (!api_key) {
      throw new ZayHttpError(404, "NOT_FOUND", "API key not found");
    }

    return respond.ok(c, { api_key });
  });

  router.post("/:id/sales-channels", requirePermission(rbac, "settings:manage"), async (c) => {
    if (!linkRegistry) {
      throw new ZayHttpError(500, "LINK_REGISTRY_UNAVAILABLE", "Link registry not configured");
    }

    const keyId = c.req.param("id");
    const allKeys = await platformService.listApiKeys();
    const apiKey = allKeys.find((k) => k.id === keyId);

    if (!apiKey) {
      throw new ZayHttpError(404, "NOT_FOUND", "API key not found");
    }

    const body = await parseJsonBody(c, syncApiKeyChannelsSchema);

    for (const scId of body.add) {
      await linkRegistry.createLink(apiKeySalesChannelLink, keyId, scId);
    }

    for (const scId of body.remove) {
      await linkRegistry.dismissLink(apiKeySalesChannelLink, keyId, scId);
    }

    const { map } = await linkRegistry.findLinkedIds("api_key", "sales_channel", [keyId]);

    return respond.ok(c, {
      api_key: {
        ...apiKey,
        salesChannelIds: map.get(keyId) ?? [],
      },
    });
  });

  return router;
}
