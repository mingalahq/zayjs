import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { ZodError } from "zod";
import { applyListQuery, parseJsonBody, parsePagination } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { RegionService } from "./service.js";

export function createRegionAdminRouter(
  regionService: RegionService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const params = parsePagination(c);
    const regions = applyListQuery(await regionService.list(), params, {
      searchText: (region) =>
        `${region.name} ${region.currencyCode} ${region.countries.map((country) => `${country.iso2} ${country.name} ${country.displayName}`).join(" ")}`,
      sortFields: {
        name: (region) => region.name,
        currencyCode: (region) => region.currencyCode,
        createdAt: (region) => region.createdAt,
        updatedAt: (region) => region.updatedAt,
      },
    });
    return respond.ok(c, { regions, count: regions.length });
  });

  router.get("/currencies", requirePermission(rbac, "settings:read"), async (c) => {
    const currencies = await regionService.listCurrencies();
    return respond.ok(c, { currencies, count: currencies.length });
  });

  router.get("/:id", requirePermission(rbac, "settings:read"), async (c) => {
    const region = await regionService.retrieve(c.req.param("id"));

    if (!region) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Region not found",
      });
    }

    return respond.ok(c, { region });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<RegionService["create"]>[0]>(c);
      const region = await regionService.create(body);

      return respond.created(c, { region });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.patch("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<RegionService["update"]>[1]>(c);
      const region = await regionService.update(c.req.param("id"), body);

      if (!region) {
        return respond.error(c, {
          status: 404,
          code: "NOT_FOUND",
          message: "Region not found",
        });
      }

      return respond.ok(c, { region });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const deleted = await regionService.delete(c.req.param("id"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Region not found",
      });
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}

export function createRegionStoreRouter(regionService: RegionService): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const regions = await regionService.list();
    return respond.ok(c, { regions, count: regions.length });
  });

  router.get("/:id", async (c) => {
    const region = await regionService.retrieve(c.req.param("id"));

    if (!region) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Region not found",
      });
    }

    return respond.ok(c, { region });
  });

  return router;
}
