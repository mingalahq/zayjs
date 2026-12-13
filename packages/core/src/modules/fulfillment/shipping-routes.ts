import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { ShippingService } from "./shipping-service.js";

export function createShippingProfilesAdminRouter(
  shippingService: ShippingService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const shipping_profiles = await shippingService.listProfiles();
    return respond.ok(c, { shipping_profiles, count: shipping_profiles.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<ShippingService["createProfile"]>[0]>(c);
    const shipping_profile = await shippingService.createProfile(body);

    return respond.created(c, { shipping_profile });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await shippingService.deleteProfile(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Shipping profile not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createFulfillmentSetsAdminRouter(
  shippingService: ShippingService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "inventory:read"), async (c) => {
    const fulfillment_sets = await shippingService.listFulfillmentSets();
    return respond.ok(c, { fulfillment_sets, count: fulfillment_sets.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<
      Parameters<ShippingService["createFulfillmentSet"]>[0] & {
        stockLocationId?: string;
      }
    >(c);
    const fulfillment_set = await shippingService.createFulfillmentSet(body, body.stockLocationId);

    return respond.created(c, { fulfillment_set });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await shippingService.deleteFulfillmentSet(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Fulfillment set not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  router.post("/:id/service-zones", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<ShippingService["createServiceZone"]>[1]>(c);
    const service_zone = await shippingService.createServiceZone(c.req.param("id"), body);

    return respond.created(c, { service_zone });
  });

  router.delete(
    "/:id/service-zones/:zoneId",
    requirePermission(rbac, "settings:manage"),
    async (c) => {
      const zoneId = c.req.param("zoneId");
      const deleted = await shippingService.deleteServiceZone(zoneId);

      if (!deleted) {
        throw new ZayHttpError(404, "NOT_FOUND", "Service zone not found");
      }

      return respond.ok(c, { id: zoneId, deleted: true });
    },
  );

  return router;
}

export function createShippingOptionsAdminRouter(
  shippingService: ShippingService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "inventory:read"), async (c) => {
    const shipping_options = await shippingService.listShippingOptions({
      currencyCode: c.req.query("currency_code")?.trim() || undefined,
      countryCode: c.req.query("country_code")?.trim() || undefined,
    });

    return respond.ok(c, { shipping_options, count: shipping_options.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<ShippingService["createShippingOption"]>[0]>(c);
    const shipping_option = await shippingService.createShippingOption(body);

    return respond.created(c, { shipping_option });
  });

  router.patch("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<Parameters<ShippingService["updateShippingOption"]>[1]>(c);
    const shipping_option = await shippingService.updateShippingOption(c.req.param("id"), body);

    if (!shipping_option) {
      throw new ZayHttpError(404, "NOT_FOUND", "Shipping option not found");
    }

    return respond.ok(c, { shipping_option });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await shippingService.deleteShippingOption(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Shipping option not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}
