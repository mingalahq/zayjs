import { InsufficientInventoryError } from "@zay/db";
import {
  type LinkRegistry,
  type OrderLifecycleRepository,
  orderPaymentCollectionLink,
} from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createDraftOrderSchema,
  type DraftOrderDTO,
  type EventBusLike,
  type OrderDTO,
  type RbacServiceLike,
} from "@zay/types";
import { Hono } from "hono";
import { parseDateRangeQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { logNonCriticalError } from "#kernel/logger";
import {
  buildAtomicAllocationRequests,
  resolvePrioritizedLocationIds,
} from "#modules/inventory/allocator";
import type { InventoryService } from "#modules/inventory/inventory-service";
import type { PaymentService } from "#modules/payment/payment-service";
import type { AuditLogService } from "#modules/platform/audit-log-service";
import type { ProductService } from "#modules/product/product-service";
import type { RegionService } from "#modules/region/region-service";
import type { StockLocationService } from "#modules/stock-location/stock-location-service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { OrderService } from "./order-service.js";

export function createDraftOrdersAdminRouter(deps: {
  orderLifecycleRepo: OrderLifecycleRepository;
  orderService: OrderService;
  paymentService: PaymentService;
  regionService?: RegionService;
  inventoryService?: InventoryService;
  stockLocationService?: StockLocationService;
  productService?: ProductService;
  auditLogService?: AuditLogService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
  rbac: RbacServiceLike;
}): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const params = parsePagination(c);
    const regionId = c.req.query("region_id")?.trim() || undefined;
    const createdRange = parseDateRangeQuery(c, "created");
    const updatedRange = parseDateRangeQuery(c, "updated");
    const page = await deps.orderLifecycleRepo.listDraftOrdersPaginated({
      q: params.q,
      status: params.status,
      regionId,
      createdAfter: createdRange.after,
      createdBefore: createdRange.before,
      updatedAfter: updatedRange.after,
      updatedBefore: updatedRange.before,
      sortBy: params.sort,
      sortOrder: params.direction,
      limit: params.limit,
      offset: params.offset,
    });

    return respond.ok(c, {
      draft_orders: page.draftOrders,
      count: page.count,
      limit: params.limit,
      offset: params.offset,
    });
  });

  router.get("/:id", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const draft_order = await deps.orderLifecycleRepo.findDraftOrderById(c.req.param("id"));

    if (!draft_order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Draft order not found");
    }

    return respond.ok(c, { draft_order });
  });

  router.post("/", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const body = await parseJsonBody(c, createDraftOrderSchema);

    if (deps.regionService) {
      const region = await deps.regionService.retrieve(body.regionId);

      if (!region) {
        throw new ZayHttpError(404, "NOT_FOUND", `Region "${body.regionId}" not found`);
      }

      if (region.currencyCode.toLowerCase() !== body.currencyCode.toLowerCase()) {
        throw new ZayHttpError(
          400,
          "CURRENCY_MISMATCH",
          `Draft order currency "${body.currencyCode}" does not match region currency "${region.currencyCode}"`,
        );
      }
    }

    const draft_order = await deps.orderLifecycleRepo.createDraftOrder(body);

    return respond.created(c, { draft_order });
  });

  async function reserveDraftOrderInventory(draft: DraftOrderDTO): Promise<string[]> {
    if (!deps.inventoryService || !deps.stockLocationService) {
      return [];
    }

    const variantLines = draft.items
      .filter((item): item is typeof item & { variantId: string } => Boolean(item.variantId))
      .map((item) => ({
        variantId: item.variantId,
        quantity: item.quantity,
        lineItemId: item.id,
      }));

    if (variantLines.length === 0) {
      return [];
    }

    try {
      const orderedLocationIds = await resolvePrioritizedLocationIds({
        salesChannelId: draft.salesChannelId,
        linkRegistry: deps.linkRegistry,
        stockLocationService: deps.stockLocationService,
      });
      const allocationReqs = await buildAtomicAllocationRequests({
        items: variantLines,
        orderedLocationIds,
        linkRegistry: deps.linkRegistry,
        productService: deps.productService,
        description: `Draft Order ${draft.id}`,
      });

      if (allocationReqs.length === 0) {
        return [];
      }

      const reservations = await deps.inventoryService.allocateAndReserve(allocationReqs);
      return reservations.map((r) => r.id);
    } catch (err) {
      if (err instanceof InsufficientInventoryError) {
        throw new ZayHttpError(409, "INSUFFICIENT_INVENTORY", err.message);
      }

      throw err;
    }
  }

  async function rollbackDraftConversion(params: {
    linkCreated: boolean;
    createdOrder: OrderDTO | null;
    collectionId: string;
    payment: { providerId: string; externalTransactionId: string };
    reservationIds: string[];
  }): Promise<void> {
    if (params.linkCreated && params.createdOrder) {
      await deps.linkRegistry
        .dismissLink(orderPaymentCollectionLink, params.createdOrder.id, params.collectionId)
        .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));
    }

    await deps.paymentService
      .cancelCollection(
        params.collectionId,
        params.payment.providerId,
        params.payment.externalTransactionId,
      )
      .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));

    for (const resId of params.reservationIds) {
      await deps.inventoryService
        ?.deleteReservation(resId)
        .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));
    }

    if (params.createdOrder) {
      await deps.orderService
        .updateStatuses(params.createdOrder.id, {
          status: "canceled",
          paymentStatus: "canceled",
        })
        .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));
    }
  }

  router.post("/:id/convert", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const draftId = c.req.param("id");
    const draft = await deps.orderLifecycleRepo.findDraftOrderById(draftId);

    if (!draft) {
      throw new ZayHttpError(404, "NOT_FOUND", "Draft order not found");
    }

    if (draft.status !== "open") {
      throw new ZayHttpError(400, "INVALID_DRAFT_STATUS", `Draft order is already ${draft.status}`);
    }

    const reservationIds = await reserveDraftOrderInventory(draft);

    let collection: Awaited<ReturnType<PaymentService["authorizeCollection"]>>["collection"];
    let payment: Awaited<ReturnType<PaymentService["authorizeCollection"]>>["payment"];

    try {
      const authorized = await deps.paymentService.authorizeCollection({
        amount: draft.total,
        currencyCode: draft.currencyCode,
        referenceId: draft.id,
      });
      collection = authorized.collection;
      payment = authorized.payment;
    } catch (err) {
      for (const resId of reservationIds) {
        await deps.inventoryService
          ?.deleteReservation(resId)
          .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));
      }

      throw err;
    }

    let createdOrder: OrderDTO | null = null;
    let updatedDraft: DraftOrderDTO | null = null;
    let linkCreated = false;

    try {
      createdOrder = await deps.orderService.create({
        regionId: draft.regionId,
        salesChannelId: draft.salesChannelId,
        customerId: draft.customerId,
        email: draft.email,
        currencyCode: draft.currencyCode,
        subtotal: draft.subtotal,
        discountTotal: 0,
        shippingTotal: draft.shippingTotal,
        taxTotal: draft.taxTotal,
        total: draft.total,
        shippingAddress: draft.shippingAddress,
        paymentStatus: "authorized",
        items: draft.items.map((item) => ({
          productId: item.productId ?? "draft",
          variantId: item.variantId ?? "draft",
          title: item.title,
          variantTitle: item.variantTitle,
          sku: item.sku,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          subtotal: item.subtotal,
        })),
        metadata: { draftOrderId: draft.id, note: draft.note, reservationIds },
      });

      await deps.linkRegistry.createLink(
        orderPaymentCollectionLink,
        createdOrder.id,
        collection.id,
      );
      linkCreated = true;

      updatedDraft = await deps.orderLifecycleRepo.markDraftOrderCompleted(
        draft.id,
        createdOrder.id,
      );

      if (!updatedDraft) {
        throw new ZayHttpError(
          409,
          "DRAFT_ORDER_ALREADY_CONVERTED",
          "Draft order has already been converted or canceled.",
        );
      }
    } catch (err) {
      await rollbackDraftConversion({
        linkCreated,
        createdOrder,
        collectionId: collection.id,
        payment,
        reservationIds,
      });

      throw err;
    }

    await deps.auditLogService?.recordFromContext(c, {
      action: "draft_order.converted",
      resourceType: "draft_order",
      resourceId: draft.id,
      resourceLabel: createdOrder.id,
    });

    await deps.events.emit("order.placed", {
      orderId: createdOrder.id,
      total: createdOrder.total,
      currencyCode: createdOrder.currencyCode,
    });

    return respond.created(c, { draft_order: updatedDraft, order: createdOrder });
  });

  router.post("/:id/cancel", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const draft = await deps.orderLifecycleRepo.cancelDraftOrder(c.req.param("id"));

    if (!draft) {
      throw new ZayHttpError(404, "NOT_FOUND", "Draft order not found");
    }

    return respond.ok(c, { draft_order: draft });
  });

  router.delete("/:id", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const id = c.req.param("id");
    const deleted = await deps.orderLifecycleRepo.deleteDraftOrder(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Draft order not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}
