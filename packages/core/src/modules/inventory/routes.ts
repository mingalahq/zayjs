import { InsufficientInventoryError } from "@zay/db";
import { type LinkRegistry, variantInventoryItemLink } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { ZodError } from "zod";
import { parseJsonBody, parsePagination } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { InventoryService } from "./service.js";

export function createInventoryAdminRouter(
  inventoryService: InventoryService,
  rbac: RbacServiceLike,
  linkRegistry?: LinkRegistry,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "inventory:read"), async (c) => {
    const pagination = parsePagination(c);
    const page = await inventoryService.listItemsPaginated({
      q: pagination.q,
      limit: pagination.limit,
      offset: pagination.offset,
    });

    return respond.ok(c, {
      inventory_items: page.items,
      count: page.count,
      limit: pagination.limit,
      offset: pagination.offset,
    });
  });

  router.get("/:id", requirePermission(rbac, "inventory:read"), async (c) => {
    const inventory_item = await inventoryService.retrieveItem(c.req.param("id"));

    if (!inventory_item) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Inventory item not found",
      });
    }

    return respond.ok(c, { inventory_item });
  });

  router.post("/", requirePermission(rbac, "inventory:write"), async (c) => {
    try {
      const body = await parseJsonBody<Record<string, unknown>>(c);
      const variantId =
        typeof body === "object" &&
        body !== null &&
        typeof body.variantId === "string" &&
        body.variantId.trim().length > 0
          ? body.variantId.trim()
          : undefined;
      const inventory_item = await inventoryService.createItem(
        body as Parameters<InventoryService["createItem"]>[0],
      );

      if (variantId && linkRegistry) {
        await linkRegistry.createLink(variantInventoryItemLink, variantId, inventory_item.id);
      }

      return respond.created(c, {
        inventory_item,
        ...(variantId ? { linked_variant_id: variantId } : {}),
      });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.post("/:id/location-levels", requirePermission(rbac, "inventory:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<InventoryService["upsertLevel"]>[1]>(c);
      const inventory_level = await inventoryService.upsertLevel(c.req.param("id"), body);

      return respond.created(c, { inventory_level });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.patch(
    "/:id/location-levels/:locationId",
    requirePermission(rbac, "inventory:write"),
    async (c) => {
      try {
        const body = await parseJsonBody<Parameters<InventoryService["adjustLevel"]>[2]>(c);
        const inventory_level = await inventoryService.adjustLevel(
          c.req.param("id"),
          c.req.param("locationId"),
          body,
        );

        if (!inventory_level) {
          return respond.error(c, {
            status: 404,
            code: "NOT_FOUND",
            message: "Inventory level not found",
          });
        }

        return respond.ok(c, { inventory_level });
      } catch (err) {
        if (err instanceof ZodError) {
          return respond.error(c, err);
        }

        throw err;
      }
    },
  );

  router.delete("/:id", requirePermission(rbac, "inventory:write"), async (c) => {
    const deleted = await inventoryService.deleteItem(c.req.param("id"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Inventory item not found",
      });
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}

export function createReservationAdminRouter(
  inventoryService: InventoryService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "inventory:read"), async (c) => {
    const inventoryItemId = c.req.query("inventory_item_id");
    const lineItemId = c.req.query("line_item_id");
    const reservations = await inventoryService.listReservations({
      inventoryItemId,
      lineItemId,
    });

    return respond.ok(c, { reservations, count: reservations.length });
  });

  router.post("/", requirePermission(rbac, "inventory:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<InventoryService["createReservation"]>[0]>(c);
      const reservation = await inventoryService.createReservation(body);

      return respond.created(c, { reservation });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      if (err instanceof InsufficientInventoryError) {
        return respond.error(c, {
          status: 409,
          code: "INSUFFICIENT_INVENTORY",
          message: err.message,
          details: {
            available: err.available,
            requested: err.requested,
          },
        });
      }

      throw err;
    }
  });

  router.delete("/:id", requirePermission(rbac, "inventory:write"), async (c) => {
    const deleted = await inventoryService.deleteReservation(c.req.param("id"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Reservation not found",
      });
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}
