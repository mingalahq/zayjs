import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { ZodError } from "zod";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { PricingService } from "./service.js";

export function createPriceListAdminRouter(
  pricingService: PricingService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const price_lists = await pricingService.listPriceLists();
    return respond.ok(c, { price_lists, count: price_lists.length });
  });

  router.get("/:id", requirePermission(rbac, "products:read"), async (c) => {
    const price_list = await pricingService.retrievePriceList(c.req.param("id"));

    if (!price_list) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Price list not found",
      });
    }

    return respond.ok(c, { price_list });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    try {
      const body = await c.req.json();
      const price_list = await pricingService.createPriceList(body);

      return respond.created(c, { price_list });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.patch("/:id", requirePermission(rbac, "products:write"), async (c) => {
    try {
      const body = await c.req.json();
      const price_list = await pricingService.updatePriceList(c.req.param("id"), body);

      if (!price_list) {
        return respond.error(c, {
          status: 404,
          code: "NOT_FOUND",
          message: "Price list not found",
        });
      }

      return respond.ok(c, { price_list });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.post("/:id/prices", requirePermission(rbac, "products:write"), async (c) => {
    const body = (await c.req.json()) as {
      prices: Array<{ priceSetId: string; currencyCode: string; amount: number }>;
    };
    const price_list = await pricingService.addPricesToPriceList(
      c.req.param("id"),
      body.prices ?? [],
    );

    if (!price_list) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Price list not found",
      });
    }

    return respond.created(c, { price_list });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const deleted = await pricingService.deletePriceList(c.req.param("id"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Price list not found",
      });
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}
