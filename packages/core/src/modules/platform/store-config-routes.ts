import { respond } from "@zay/module-sdk";
import { type RbacServiceLike, updateStoreSchema } from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import { type AuditLogService, computeFieldDiff } from "./audit-log-service.js";
import type { PlatformService } from "./platform-service.js";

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
  auditLogService?: AuditLogService,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const store = await platformService.getStore();

    return respond.ok(c, { store });
  });

  router.patch("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody(c, updateStoreSchema);
    const before = auditLogService ? await platformService.getStore() : null;
    const store = await platformService.updateStore(body);

    if (auditLogService) {
      const diff = computeFieldDiff(
        before as unknown as Record<string, unknown>,
        store as unknown as Record<string, unknown>,
      );

      if (Object.keys(diff.changes).length > 0) {
        await auditLogService.recordFromContext(c, {
          action: "store.updated",
          resourceType: "store",
          resourceId: store.id,
          resourceLabel: store.name,
          diff,
        });
      }
    }

    return respond.ok(c, { store });
  });

  return router;
}
