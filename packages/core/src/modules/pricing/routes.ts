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
import { addPriceListPricesSchema } from "./schemas.js";
import type { PricingService } from "./service.js";

export function createPriceListAdminRouter(
  pricingService: PricingService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const allPriceLists = await pricingService.listPriceLists();
    const params = parsePagination(c);
    const type = c.req.query("type")?.trim() || undefined;
    const createdRange = parseDateRangeQuery(c, "created");
    const filtered = allPriceLists.filter((pl) => {
      if (params.status && pl.status !== params.status) {
        return false;
      }
      if (type && pl.type !== type) {
        return false;
      }
      if (!matchesDateRange(pl.createdAt, createdRange)) {
        return false;
      }
      return true;
    });
    const page = applyPagination(
      filtered,
      params,
      (pl) => `${pl.title} ${pl.description ?? ""} ${pl.type} ${pl.status}`,
      {
        title: (pl) => pl.title,
        type: (pl) => pl.type,
        status: (pl) => pl.status,
        prices: (pl) => pl.prices.length,
        window: (pl) => pl.startsAt,
      },
    );

    return respond.ok(c, {
      price_lists: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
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
      const body = await parseJsonBody<Parameters<PricingService["createPriceList"]>[0]>(c);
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
      const body = await parseJsonBody<Parameters<PricingService["updatePriceList"]>[1]>(c);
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
    const body = await parseJsonBody(c, addPriceListPricesSchema);
    const price_list = await pricingService.addPricesToPriceList(c.req.param("id"), body.prices);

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
