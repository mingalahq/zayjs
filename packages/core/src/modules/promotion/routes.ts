import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { ZodError } from "zod";
import { parseJsonBody } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { PromotionService } from "./service.js";

export function createPromotionAdminRouter(
  promotionService: PromotionService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const promotions = await promotionService.list();
    return respond.ok(c, { promotions, count: promotions.length });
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
