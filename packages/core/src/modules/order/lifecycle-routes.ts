import {
  type LinkRegistry,
  type OrderLifecycleRepository,
  orderPaymentCollectionLink,
} from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createDraftOrderSchema,
  createOrderClaimSchema,
  createOrderEditSchema,
  createOrderExchangeSchema,
  createRefundReasonSchema,
  createReturnReasonSchema,
  type DraftOrderDTO,
  type EventBusLike,
  type OrderDTO,
  type RbacServiceLike,
  receiveReturnSchema,
  resolveOrderClaimSchema,
  WorkflowExecutionError,
} from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import type { ZayCoreWorkflows } from "#kernel/types";
import { logNonCriticalError } from "#kernel/logger";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type { FulfillmentService } from "../fulfillment/service.js";
import type { InventoryService } from "../inventory/service.js";
import type { PaymentService } from "../payment/service.js";
import type { OrderService } from "./service.js";

export function createReturnReasonsAdminRouter(
  repo: OrderLifecycleRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const return_reasons = await repo.listReturnReasons();
    return respond.ok(c, { return_reasons, count: return_reasons.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody(c, createReturnReasonSchema);
    const return_reason = await repo.createReturnReason(body);

    return respond.created(c, { return_reason });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await repo.deleteReturnReason(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Return reason not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createRefundReasonsAdminRouter(
  repo: OrderLifecycleRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const refund_reasons = await repo.listRefundReasons();
    return respond.ok(c, { refund_reasons, count: refund_reasons.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody(c, createRefundReasonSchema);
    const refund_reason = await repo.createRefundReason(body);

    return respond.created(c, { refund_reason });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await repo.deleteRefundReason(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Refund reason not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createDraftOrdersAdminRouter(deps: {
  orderLifecycleRepo: OrderLifecycleRepository;
  orderService: OrderService;
  paymentService: PaymentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
  rbac: RbacServiceLike;
}): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const draft_orders = await deps.orderLifecycleRepo.listDraftOrders();
    return respond.ok(c, { draft_orders, count: draft_orders.length });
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
    const draft_order = await deps.orderLifecycleRepo.createDraftOrder(body);

    return respond.created(c, { draft_order });
  });

  router.post("/:id/convert", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const draftId = c.req.param("id");
    const draft = await deps.orderLifecycleRepo.findDraftOrderById(draftId);

    if (!draft) {
      throw new ZayHttpError(404, "NOT_FOUND", "Draft order not found");
    }

    if (draft.status !== "open") {
      throw new ZayHttpError(400, "INVALID_DRAFT_STATUS", `Draft order is already ${draft.status}`);
    }

    const { collection, payment } = await deps.paymentService.authorizeCollection({
      amount: draft.total,
      currencyCode: draft.currencyCode,
      referenceId: draft.id,
    });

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
        metadata: { draftOrderId: draft.id, note: draft.note },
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
      if (linkCreated && createdOrder) {
        await deps.linkRegistry
          .dismissLink(orderPaymentCollectionLink, createdOrder.id, collection.id)
          .catch((cleanupErr) => logNonCriticalError("order:lifecycle-routes", cleanupErr));
      }

      await deps.paymentService
        .cancelCollection(collection.id, payment.providerId, payment.externalTransactionId)
        .catch((cleanupErr) => logNonCriticalError("order:lifecycle-routes", cleanupErr));

      if (createdOrder) {
        await deps.orderService
          .updateStatuses(createdOrder.id, {
            status: "canceled",
            paymentStatus: "canceled",
          })
          .catch((cleanupErr) => logNonCriticalError("order:lifecycle-routes", cleanupErr));
      }

      throw err;
    }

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

export function createOrderAdvancedRouter(deps: {
  orderLifecycleRepo: OrderLifecycleRepository;
  orderService: OrderService;
  inventoryService: InventoryService;
  fulfillmentService?: FulfillmentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
  workflows: WorkflowEngine;
  coreWorkflows: Pick<ZayCoreWorkflows, "createOrderExchange" | "createOrderClaim">;
  rbac: RbacServiceLike;
}): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  // Receive a return and optionally restock inventory
  router.post(
    "/:id/returns/:returnId/receive",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const returnId = c.req.param("returnId");

      const order = await deps.orderService.retrieve(orderId);

      if (!order) {
        throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
      }

      const targetReturn = order.returns.find((r) => r.id === returnId);

      if (!targetReturn) {
        throw new ZayHttpError(404, "NOT_FOUND", "Return not found for this order");
      }

      if (targetReturn.status !== "requested") {
        throw new ZayHttpError(
          409,
          "CONFLICT",
          `Return cannot be received because it is already ${targetReturn.status}.`,
        );
      }

      const body = await parseJsonBody(c, receiveReturnSchema, { allowEmpty: true });

      if (body.restock && !body.locationId) {
        throw new ZayHttpError(
          400,
          "BAD_REQUEST",
          "A warehouse locationId is required when restocking returned items.",
        );
      }

      const itemsToReceive = body.items && body.items.length > 0 ? body.items : targetReturn.items;

      const received = await deps.orderLifecycleRepo.markReturnReceived(returnId, {
        locationId: body.locationId ?? null,
        items: itemsToReceive,
      });

      if (!received) {
        throw new ZayHttpError(
          409,
          "RETURN_ALREADY_PROCESSED",
          "Return has already been received or canceled.",
        );
      }

      const restockedItems: Array<{
        orderItemId: string;
        inventoryItemId: string;
        locationId: string;
        quantity: number;
      }> = [];

      if (body.restock && body.locationId) {
        for (const retItem of itemsToReceive) {
          const line = order.items.find((i) => i.id === retItem.orderItemId);

          if (!line) {
            continue;
          }

          const { map } = await deps.linkRegistry.findLinkedIds(
            "product_variant",
            "inventory_item",
            [line.variantId],
          );
          const invItemId = map.get(line.variantId)?.[0];

          if (invItemId) {
            await deps.inventoryService.adjustLevel(invItemId, body.locationId, {
              delta: retItem.quantity,
            });
            restockedItems.push({
              orderItemId: retItem.orderItemId,
              inventoryItemId: invItemId,
              locationId: body.locationId,
              quantity: retItem.quantity,
            });
          }
        }
      }

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;

      await deps.orderService
        .addEvent(orderId, {
          type: "order.note",
          actor,
          message: body.restock
            ? `Return ${returnId} received & restocked`
            : `Return ${returnId} received`,
          metadata: {
            returnId,
            restocked: body.restock,
            locationId: body.locationId,
            restockedItems,
          },
        })
        .catch((err) => logNonCriticalError("order:lifecycle-routes", err));

      return respond.ok(c, { return: received, restocked_items: restockedItems });
    },
  );

  // Cancel a pending (requested) return
  router.post(
    "/:id/returns/:returnId/cancel",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const returnId = c.req.param("returnId");

      const order = await deps.orderService.retrieve(orderId);

      if (!order) {
        throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
      }

      const targetReturn = order.returns.find((r) => r.id === returnId);

      if (!targetReturn) {
        throw new ZayHttpError(404, "NOT_FOUND", "Return not found for this order");
      }

      if (targetReturn.status !== "requested") {
        throw new ZayHttpError(
          409,
          "CONFLICT",
          `Return cannot be canceled because it is already ${targetReturn.status}.`,
        );
      }

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      const canceled = await deps.orderService.cancelReturn(orderId, returnId, actor);

      if (!canceled) {
        throw new ZayHttpError(404, "NOT_FOUND", "Return not found for this order");
      }

      const updatedOrder = await deps.orderService.retrieve(orderId);
      const updatedReturn = updatedOrder?.returns.find((r) => r.id === returnId) ?? {
        ...targetReturn,
        status: "canceled" as const,
      };

      return respond.ok(c, { return: updatedReturn });
    },
  );

  // Order edits / changes
  router.get("/:id/changes", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const changes = await deps.orderLifecycleRepo.listOrderChanges(c.req.param("id"));
    return respond.ok(c, { order_changes: changes, count: changes.length });
  });

  router.post("/:id/edits", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const body = await parseJsonBody(c, createOrderEditSchema);
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
    const change = await deps.orderLifecycleRepo.applyOrderChange(orderId, body.actions, actor);

    await deps.orderService
      .addEvent(orderId, {
        type: "order.note",
        actor,
        message: `Order edited (${body.actions.length} change${body.actions.length > 1 ? "s" : ""})`,
        metadata: { changeId: change.id, differenceAmount: change.differenceAmount },
      })
      .catch((err) => logNonCriticalError("order:lifecycle-routes", err));

    const updatedOrder = await deps.orderService.retrieve(orderId);

    return respond.created(c, { order_change: change, order: updatedOrder });
  });

  // Exchanges
  router.get("/:id/exchanges", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const exchanges = await deps.orderLifecycleRepo.listExchanges(orderId);

    return respond.ok(c, { exchanges, count: exchanges.length });
  });

  router.post("/:id/exchanges", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, createOrderExchangeSchema);
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;

    try {
      const res = await deps.workflows.execute(deps.coreWorkflows.createOrderExchange, {
        orderId,
        actor,
        ...body,
      });

      return respond.created(c, { exchange: res.output });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw new ZayHttpError(400, "EXCHANGE_FAILED", err.message);
      }

      throw err;
    }
  });

  router.post(
    "/:id/exchanges/:exchangeId/cancel",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const exchangeId = c.req.param("exchangeId");
      const existing = await deps.orderLifecycleRepo.findExchangeById(exchangeId);

      if (!existing || existing.orderId !== orderId) {
        throw new ZayHttpError(404, "NOT_FOUND", "Exchange not found for this order");
      }

      if (existing.status === "canceled") {
        return respond.ok(c, { exchange: existing });
      }

      const reservationIds = Array.isArray(existing.metadata?.reservationIds)
        ? (existing.metadata.reservationIds as string[])
        : [];

      for (const resId of reservationIds) {
        await deps.inventoryService
          .deleteReservation(resId)
          .catch((err) => logNonCriticalError("order:lifecycle-routes", err));
      }

      if (existing.fulfillmentId && deps.fulfillmentService) {
        const ful = await deps.fulfillmentService.retrieve(existing.fulfillmentId);

        if (ful && ful.status === "created") {
          await deps.fulfillmentService
            .cancelFulfillment(ful.id, orderId)
            .catch((err) => logNonCriticalError("order:lifecycle-routes", err));
        }
      }

      const canceled = await deps.orderLifecycleRepo.updateExchange(exchangeId, {
        status: "canceled",
      });
      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "order.exchange_canceled",
          actor,
          message: `Exchange ${exchangeId} canceled`,
          metadata: { exchangeId },
        })
        .catch((err) => logNonCriticalError("order:lifecycle-routes", err));
      await deps.events.emit("order.exchange_canceled", { orderId, exchangeId });

      return respond.ok(c, { exchange: canceled });
    },
  );

  // Damage / Missing-Item Claims
  router.get("/:id/claims", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const claims = await deps.orderLifecycleRepo.listClaims(orderId);

    return respond.ok(c, { claims, count: claims.length });
  });

  router.post("/:id/claims", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, createOrderClaimSchema);
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;

    try {
      const res = await deps.workflows.execute(deps.coreWorkflows.createOrderClaim, {
        orderId,
        actor,
        ...body,
      });

      return respond.created(c, { claim: res.output });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw new ZayHttpError(400, "CLAIM_FAILED", err.message);
      }

      throw err;
    }
  });

  router.post(
    "/:id/claims/:claimId/resolve",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const claimId = c.req.param("claimId");
      const existing = await deps.orderLifecycleRepo.findClaimById(claimId);

      if (!existing || existing.orderId !== orderId) {
        throw new ZayHttpError(404, "NOT_FOUND", "Claim not found for this order");
      }

      const body = await parseJsonBody(c, resolveOrderClaimSchema, { allowEmpty: true });
      const resolved = await deps.orderLifecycleRepo.updateClaim(claimId, {
        status: "resolved",
        ...(body.note !== undefined ? { note: body.note } : {}),
      });
      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "order.claim_resolved",
          actor,
          message: `Claim ${claimId} resolved`,
          metadata: { claimId },
        })
        .catch((err) => logNonCriticalError("order:lifecycle-routes", err));
      await deps.events.emit("order.claim_resolved", { orderId, claimId });

      return respond.ok(c, { claim: resolved });
    },
  );

  return router;
}
