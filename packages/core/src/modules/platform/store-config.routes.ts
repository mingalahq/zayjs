import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { PlatformService } from "./service.js";

export function createStoreConfigStoreRouter(
  platformService: PlatformService,
  publicPluginConfig: Record<string, Record<string, unknown>> = {},
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const full = await platformService.getStore();

    return respond.ok(c, {
      store: {
        id: full.id,
        name: full.name,
        defaultCurrencyCode: full.defaultCurrencyCode,
        supportedCurrencyCodes: full.supportedCurrencyCodes,
        defaultRegionId: full.defaultRegionId,
        defaultSalesChannelId: full.defaultSalesChannelId,
        pluginConfig: publicPluginConfig,
      },
    });
  });

  return router;
}

export function createStoreSettingsAdminRouter(
  platformService: PlatformService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const store = await platformService.getStore();

    return respond.ok(c, { store });
  });

  router.patch("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody(c);
    const store = await platformService.updateStore(body);

    return respond.ok(c, { store });
  });

  return router;
}
