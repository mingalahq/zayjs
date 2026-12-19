import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { ZodError } from "zod";
import {
  applyPagination,
  matchesDateRange,
  parseDateRangeQuery,
  parseJsonBody,
  parsePagination,
} from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { PromotionService } from "./service.js";

export function createPromotionAdminRouter(
  promotionService: PromotionService,
  rbac: RbacServiceLike,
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
    try {
      const body = await parseJsonBody<Parameters<PromotionService["create"]>[0]>(c);
      const promotion = await promotionService.create(body);

      return respond.created(c, { promotion });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.patch("/:id", requirePermission(rbac, "products:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<PromotionService["update"]>[1]>(c);
      const promotion = await promotionService.update(c.req.param("id"), body);

      if (!promotion) {
        return respond.error(c, {
          status: 404,
          code: "NOT_FOUND",
          message: "Promotion not found",
        });
      }

      return respond.ok(c, { promotion });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const deleted = await promotionService.delete(c.req.param("id"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Promotion not found",
      });
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}
