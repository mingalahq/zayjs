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
import { addPriceListPricesSchema } from "./pricing-schemas.js";
import type { PricingService } from "./pricing-service.js";

export function createPriceListAdminRouter(
  pricingService: PricingService,
  rbac: RbacServiceLike,
  auditLogService?: AuditLogService,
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
    const body = await parseJsonBody<Parameters<PricingService["createPriceList"]>[0]>(c);
    const price_list = await pricingService.createPriceList(body);

    if (auditLogService) {
      await auditLogService.recordFromContext(c, {
        action: "price_list.created",
        resourceType: "price_list",
        resourceId: price_list.id,
        resourceLabel: price_list.title,
        diff: computeFieldDiff(null, {
          title: price_list.title,
          type: price_list.type,
          status: price_list.status,
          startsAt: price_list.startsAt,
          endsAt: price_list.endsAt,
        }),
      });
    }

    return respond.created(c, { price_list });
  });

  router.patch("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const body = await parseJsonBody<Parameters<PricingService["updatePriceList"]>[1]>(c);
    const before = auditLogService ? await pricingService.retrievePriceList(id) : null;
    const price_list = await pricingService.updatePriceList(id, body);

    if (!price_list) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Price list not found",
      });
    }

    if (auditLogService) {
      const diff = computeFieldDiff(
        before
          ? {
              title: before.title,
              description: before.description,
              type: before.type,
              status: before.status,
              startsAt: before.startsAt,
              endsAt: before.endsAt,
            }
          : null,
        {
          title: price_list.title,
          description: price_list.description,
          type: price_list.type,
          status: price_list.status,
          startsAt: price_list.startsAt,
          endsAt: price_list.endsAt,
        },
      );

      if (Object.keys(diff.changes).length > 0) {
        await auditLogService.recordFromContext(c, {
          action: "price_list.updated",
          resourceType: "price_list",
          resourceId: price_list.id,
          resourceLabel: price_list.title,
          diff,
        });
      }
    }

    return respond.ok(c, { price_list });
  });

  router.post("/:id/prices", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const body = await parseJsonBody(c, addPriceListPricesSchema);
    const before = auditLogService ? await pricingService.retrievePriceList(id) : null;
    const price_list = await pricingService.addPricesToPriceList(id, body.prices);

    if (!price_list) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Price list not found",
      });
    }

    if (auditLogService) {
      await auditLogService.recordFromContext(c, {
        action: "price_list.prices_added",
        resourceType: "price_list",
        resourceId: price_list.id,
        resourceLabel: price_list.title,
        diff: computeFieldDiff(
          { priceCount: before?.prices.length ?? 0 },
          { priceCount: price_list.prices.length },
          {
            metadata: {
              addedPrices: body.prices.map((p) => ({
                priceSetId: p.priceSetId,
                currencyCode: p.currencyCode,
                amount: p.amount,
              })),
            },
          },
        ),
      });
    }

    return respond.created(c, { price_list });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const before = auditLogService ? await pricingService.retrievePriceList(id) : null;
    const deleted = await pricingService.deletePriceList(id);

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Price list not found",
      });
    }

    if (auditLogService) {
      await auditLogService.recordFromContext(c, {
        action: "price_list.deleted",
        resourceType: "price_list",
        resourceId: id,
        resourceLabel: before?.title ?? id,
        diff: computeFieldDiff(
          before ? { title: before.title, status: before.status } : { id },
          null,
        ),
      });
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}
