import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import {
  applyPagination,
  matchesDateRange,
  parseDateRangeQuery,
  parseJsonBody,
  parsePagination,
} from "#http/utils";
import { type AuditLogService, computeFieldDiff } from "#modules/platform/audit-log-service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { PromotionService } from "./promotion-service.js";

export function createPromotionAdminRouter(
  promotionService: PromotionService,
  rbac: RbacServiceLike,
  auditLogService?: AuditLogService,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const allPromotions = await promotionService.list();
    const params = parsePagination(c);
    const type = c.req.query("type")?.trim() || undefined;
    const createdRange = parseDateRangeQuery(c, "created");
    const filtered = allPromotions.filter((p) => {
      if (params.status && p.status !== params.status) {
        return false;
      }
      if (type && p.type !== type) {
        return false;
      }
      if (!matchesDateRange(p.createdAt, createdRange)) {
        return false;
      }
      return true;
    });
    const page = applyPagination(filtered, params, (p) => `${p.code} ${p.type} ${p.status}`, {
      code: (promotion) => promotion.code,
      discount: (promotion) => promotion.value,
      usage: (promotion) => promotion.usageCount,
      status: (promotion) => promotion.status,
    });

    return respond.ok(c, {
      promotions: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.get("/:id", requirePermission(rbac, "products:read"), async (c) => {
    const promotion = await promotionService.retrieve(c.req.param("id"));

    if (!promotion) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Promotion not found",
      });
    }

    return respond.ok(c, { promotion });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody<Parameters<PromotionService["create"]>[0]>(c);
    const promotion = await promotionService.create(body);

    await auditLogService?.recordFromContext(c, {
      action: "promotion.created",
      resourceType: "promotion",
      resourceId: promotion.id,
      resourceLabel: promotion.code,
      diff: computeFieldDiff(null, { ...promotion }),
    });

    return respond.created(c, { promotion });
  });

  router.patch("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const before = await promotionService.retrieve(id);
    const body = await parseJsonBody<Parameters<PromotionService["update"]>[1]>(c);
    const promotion = await promotionService.update(id, body);

    if (!promotion) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Promotion not found",
      });
    }

    await auditLogService?.recordFromContext(c, {
      action: "promotion.updated",
      resourceType: "promotion",
      resourceId: promotion.id,
      resourceLabel: promotion.code,
      diff: computeFieldDiff(before ? { ...before } : null, { ...promotion }),
    });

    return respond.ok(c, { promotion });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const before = await promotionService.retrieve(id);
    const deleted = await promotionService.delete(id);

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Promotion not found",
      });
    }

    await auditLogService?.recordFromContext(c, {
      action: "promotion.deleted",
      resourceType: "promotion",
      resourceId: id,
      resourceLabel: before?.code ?? id,
      diff: computeFieldDiff(before ? { ...before } : null, null),
    });

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}
