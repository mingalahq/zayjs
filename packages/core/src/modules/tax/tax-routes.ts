import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { applyListQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { TaxService } from "./tax-service.js";

export function createTaxAdminRouter(
  taxService: TaxService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const params = parsePagination(c);
    const tax_regions = applyListQuery(await taxService.listRegions(), params, {
      searchText: (region) =>
        `${region.countryCode} ${region.provinceCode ?? ""} ${region.rates.map((rate) => `${rate.name} ${rate.code ?? ""}`).join(" ")}`,
      sortFields: {
        countryCode: (region) => region.countryCode,
        provinceCode: (region) => region.provinceCode,
        defaultRate: (region) => region.defaultRate,
        isTaxInclusive: (region) => region.isTaxInclusive,
      },
    });
    return respond.ok(c, { tax_regions, count: tax_regions.length });
  });

  router.get("/:id", requirePermission(rbac, "settings:read"), async (c) => {
    const tax_region = await taxService.retrieveRegion(c.req.param("id"));

    if (!tax_region) {
      throw new ZayHttpError(404, "NOT_FOUND", "Tax region not found");
    }

    return respond.ok(c, { tax_region });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<TaxService["createRegion"]>[0]>(c);
    const tax_region = await taxService.createRegion(body);

    return respond.created(c, { tax_region });
  });

  router.patch("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<TaxService["updateRegion"]>[1]>(c);
    const tax_region = await taxService.updateRegion(c.req.param("id"), body);

    if (!tax_region) {
      throw new ZayHttpError(404, "NOT_FOUND", "Tax region not found");
    }

    return respond.ok(c, { tax_region });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await taxService.deleteRegion(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Tax region not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  router.post("/:id/rates", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<TaxService["createRate"]>[1]>(c);

    try {
      const tax_rate = await taxService.createRate(c.req.param("id"), body);
      return respond.created(c, { tax_rate });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        throw err;
      }

      throw new ZayHttpError(404, "NOT_FOUND", err instanceof Error ? err.message : String(err));
    }
  });

  router.patch("/:id/rates/:rateId", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<TaxService["updateRate"]>[1]>(c);
    const tax_rate = await taxService.updateRate(c.req.param("rateId"), body);

    if (!tax_rate) {
      throw new ZayHttpError(404, "NOT_FOUND", "Tax rate not found");
    }

    return respond.ok(c, { tax_rate });
  });

  router.delete("/:id/rates/:rateId", requirePermission(rbac, "settings:manage"), async (c) => {
    const rateId = c.req.param("rateId");
    const deleted = await taxService.deleteRate(rateId);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Tax rate not found");
    }

    return respond.ok(c, { id: rateId, deleted: true });
  });

  return router;
}
