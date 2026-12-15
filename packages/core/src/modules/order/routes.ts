import type { LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createOrderFulfillmentSchema,
  createOrderNoteSchema,
  createOrderReturnSchema,
  type FulfillmentDTO,
  type OrderDTO,
  type OrderFulfillmentStatus,
  type PaymentCollectionDTO,
  type PaymentRefundDTO,
  type RbacServiceLike,
  refundOrderSchema,
  shipFulfillmentSchema,
  type WorkflowDefinition,
  WorkflowExecutionError,
} from "@zay/types";
import { Hono } from "hono";
import { z } from "zod";
import { parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { logNonCriticalError } from "#kernel/logger";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type {
  CreateFulfillmentWorkflowInput,
  RefundPaymentWorkflowInput,
  ShipFulfillmentWorkflowInput,
} from "#workflows/types";
import type { FulfillmentService } from "../fulfillment/service.js";
import type { InventoryService } from "../inventory/service.js";
import type { PaymentService } from "../payment/service.js";
import { verifyGuestOrderToken } from "./order-token.js";
import { getOrderCancelRestriction, type OrderService } from "./service.js";

export interface OrderRouteDeps {
  orderService: OrderService;
  paymentService: PaymentService;
  fulfillmentService: FulfillmentService;
  inventoryService?: InventoryService;
  linkRegistry: LinkRegistry;
  workflows: WorkflowEngine;
  createFulfillmentWorkflow: WorkflowDefinition<
    CreateFulfillmentWorkflowInput,
    { order: OrderDTO; fulfillment: FulfillmentDTO }
  >;
  shipFulfillmentWorkflow?: WorkflowDefinition<ShipFulfillmentWorkflowInput, FulfillmentDTO>;
  refundPaymentWorkflow: WorkflowDefinition<
    RefundPaymentWorkflowInput,
    { order: OrderDTO; collection: PaymentCollectionDTO; refund: PaymentRefundDTO }
  >;
  rbac: RbacServiceLike;
  /** Secret used to verify signed guest order confirmation tokens on `GET /store/orders/:id`. */
  orderTokenSecret?: string;
}

const capturePaymentSchema = z.object({
  paymentId: z.string().trim().min(1).optional(),
  amount: z.number().int().positive().optional(),
});

const cancelOrderSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

/**
 * Batched order hydration: eliminates N+1 queries by performing 2 link lookups
 * and 2 IN-clause entity queries for the entire page.
 */
async function hydrateOrders(
  orders: OrderDTO[],
  deps: Pick<OrderRouteDeps, "linkRegistry" | "paymentService" | "fulfillmentService">,
): Promise<OrderDTO[]> {
  if (orders.length === 0) {
    return [];
  }

  const orderIds = orders.map((o) => o.id);

  const [{ map: payMap }, { map: fulMap }] = await Promise.all([
    deps.linkRegistry.findLinkedIds("order", "payment_collection", orderIds),
    deps.linkRegistry.findLinkedIds("order", "fulfillment", orderIds),
  ]);

  const allPayIds = Array.from(new Set(Array.from(payMap.values()).flat()));
  const allFulIds = Array.from(new Set(Array.from(fulMap.values()).flat()));

  const [allCollections, allFulfillments] = await Promise.all([
    allPayIds.length > 0 ? deps.paymentService.findCollectionsByIds(allPayIds) : [],
    allFulIds.length > 0 ? deps.fulfillmentService.findByIds(allFulIds) : [],
  ]);

  const payById = new Map(allCollections.map((col) => [col.id, col]));
  const fulById = new Map(allFulfillments.map((f) => [f.id, f]));

  return orders.map((order) => ({
    ...order,
    paymentCollections: (payMap.get(order.id) ?? [])
      .map((id) => payById.get(id))
      .filter((col): col is PaymentCollectionDTO => Boolean(col)),
    fulfillments: (fulMap.get(order.id) ?? [])
      .map((id) => fulById.get(id))
      .filter((f): f is FulfillmentDTO => Boolean(f)),
  }));
}

async function hydrateOrder(order: OrderDTO, deps: OrderRouteDeps): Promise<OrderDTO> {
  const [hydrated] = await hydrateOrders([order], deps);
  return hydrated ?? order;
}

async function assertOrderFulfillmentLinked(
  orderId: string,
  fulfillmentId: string,
  deps: OrderRouteDeps,
): Promise<OrderDTO> {
  const order = await deps.orderService.retrieve(orderId);

  if (!order) {
    throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
  }

  const { map } = await deps.linkRegistry.findLinkedIds("order", "fulfillment", [orderId]);
  const linkedIds = map.get(orderId) ?? [];

  if (!linkedIds.includes(fulfillmentId)) {
    throw new ZayHttpError(404, "NOT_FOUND", "Fulfillment not found for this order");
  }

  return order;
}

function deriveOrderFulfillmentStatus(order: OrderDTO): OrderFulfillmentStatus {
  const active = (order.fulfillments ?? []).filter((f) => f.status !== "canceled");

  if (active.length === 0) {
    return order.fulfillmentStatus;
  }

  const allItemsFulfilled =
    order.items.length > 0 && order.items.every((item) => item.fulfilledQuantity >= item.quantity);

  if (active.every((f) => f.status === "delivered") && allItemsFulfilled) {
    return "delivered";
  }

  if (active.some((f) => f.status === "delivered")) {
    return "partially_delivered";
  }

  if (
    active.every((f) => f.status === "shipped" || f.status === "delivered") &&
    allItemsFulfilled
  ) {
    return "shipped";
  }

  if (active.some((f) => f.status === "shipped")) {
    return "partially_shipped";
  }

  return allItemsFulfilled ? "fulfilled" : "partially_fulfilled";
}

function shouldCompleteOrder(order: OrderDTO): boolean {
  if (order.status !== "pending") {
    return false;
  }

  if (order.paymentStatus !== "captured") {
    return false;
  }

  if (order.fulfillmentStatus !== "delivered" && order.fulfillmentStatus !== "fulfilled") {
    return false;
  }

  const activeFulfillments = (order.fulfillments ?? []).filter((f) => f.status !== "canceled");

  return activeFulfillments.length > 0 && activeFulfillments.every((f) => f.status === "delivered");
}

async function syncFulfillmentAndCompletion(
  order: OrderDTO,
  deps: OrderRouteDeps,
  actor: string | null,
): Promise<OrderDTO> {
  const hydrated = await hydrateOrder(order, deps);
  const nextFulfillmentStatus = deriveOrderFulfillmentStatus(hydrated);

  let current = hydrated;

  if (nextFulfillmentStatus !== hydrated.fulfillmentStatus) {
    const updated = await deps.orderService.updateStatuses(order.id, {
      fulfillmentStatus: nextFulfillmentStatus,
    });
    current = updated
      ? await hydrateOrder(updated, deps)
      : { ...hydrated, fulfillmentStatus: nextFulfillmentStatus };
  }

  if (!shouldCompleteOrder(current)) {
    return current;
  }

  const completed = await deps.orderService.updateStatuses(order.id, {
    status: "completed",
  });

  await deps.orderService
    .addEvent(order.id, {
      type: "order.note",
      actor,
      message: "Order completed",
    })
    .catch((err) => logNonCriticalError("order:routes", err));

  return completed ? await hydrateOrder(completed, deps) : { ...current, status: "completed" };
}

export function createOrderAdminRouter(deps: OrderRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const pagination = parsePagination(c);
    const paymentStatus = c.req.query("payment_status")?.trim() || undefined;
    const fulfillmentStatus = c.req.query("fulfillment_status")?.trim() || undefined;

    const page = await deps.orderService.listPaginated({
      q: pagination.q,
      paymentStatus,
      fulfillmentStatus,
      limit: pagination.limit,
      offset: pagination.offset,
    });

    const hydrated = await hydrateOrders(page.orders, deps);

    return respond.ok(c, {
      orders: hydrated,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.get("/:id", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const order = await deps.orderService.retrieve(c.req.param("id"));

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    return respond.ok(c, { order: await hydrateOrder(order, deps) });
  });

  router.get("/:id/events", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const events = await deps.orderService.listEvents(orderId);

    return respond.ok(c, { events, count: events.length });
  });

  router.post("/:id/notes", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const body = await parseJsonBody(c, createOrderNoteSchema);
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
    const event = await deps.orderService.addNote(orderId, body.message, actor);

    return respond.created(c, { event });
  });

  router.post("/:id/capture", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const body = await parseJsonBody(c, capturePaymentSchema, {
      allowEmpty: true,
    });
    const hydrated = await hydrateOrder(order, deps);
    const targetPaymentId =
      body.paymentId ?? hydrated.paymentCollections?.flatMap((col) => col.payments)[0]?.id;

    if (!targetPaymentId) {
      throw new ZayHttpError(400, "BAD_REQUEST", "No payment to capture");
    }

    let collection: PaymentCollectionDTO;

    try {
      collection = await deps.paymentService.capturePayment(targetPaymentId, body.amount);
    } catch (err) {
      throw new ZayHttpError(400, "BAD_REQUEST", err instanceof Error ? err.message : String(err));
    }

    const updated =
      (await deps.orderService.updateStatuses(orderId, {
        paymentStatus: collection.status,
      })) ?? order;

    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
    await deps.orderService
      .addEvent(orderId, {
        type: "payment.captured",
        actor,
        message: "Payment captured",
        metadata: {
          paymentId: targetPaymentId,
          amount: body.amount ?? collection.capturedAmount,
        },
      })
      .catch((err) => logNonCriticalError("order:routes", err));

    const hydratedAfterCapture = await syncFulfillmentAndCompletion(updated, deps, actor);

    return respond.ok(c, {
      order: hydratedAfterCapture,
      payment_collection: collection,
    });
  });

  router.post("/:id/refund", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, refundOrderSchema);

    try {
      const res = await deps.workflows.execute(deps.refundPaymentWorkflow, {
        orderId,
        paymentId: body.paymentId,
        amount: body.amount,
        reason: body.reason,
      });

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "payment.refunded",
          actor,
          message: body.reason ? `Payment refunded: ${body.reason}` : "Payment refunded",
          metadata: { refundId: res.output.refund.id, amount: body.amount },
        })
        .catch((err) => logNonCriticalError("order:routes", err));

      return respond.ok(c, {
        order: await hydrateOrder(res.output.order, deps),
        refund: res.output.refund,
        payment_collection: res.output.collection,
      });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw new ZayHttpError(400, "REFUND_FAILED", err.message);
      }

      throw err;
    }
  });

  router.post("/:id/fulfillments", requirePermission(deps.rbac, "fulfillment:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, createOrderFulfillmentSchema, {
      allowEmpty: true,
    });

    try {
      const res = await deps.workflows.execute(deps.createFulfillmentWorkflow, {
        orderId,
        locationId: body.locationId,
        providerId: body.providerId,
        items: body.items,
      });

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "fulfillment.created",
          actor,
          message: `Fulfillment ${res.output.fulfillment.id} created`,
          metadata: {
            fulfillmentId: res.output.fulfillment.id,
            trackingNumber: res.output.fulfillment.trackingNumber,
          },
        })
        .catch((err) => logNonCriticalError("order:routes", err));

      return respond.created(c, {
        order: await hydrateOrder(res.output.order, deps),
        fulfillment: res.output.fulfillment,
      });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw new ZayHttpError(400, "FULFILLMENT_FAILED", err.message);
      }

      throw err;
    }
  });

  router.post(
    "/:id/fulfillments/:fulfillmentId/ship",
    requirePermission(deps.rbac, "fulfillment:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const fulfillmentId = c.req.param("fulfillmentId");
      await assertOrderFulfillmentLinked(orderId, fulfillmentId, deps);
      const body = await parseJsonBody(c, shipFulfillmentSchema, {
        allowEmpty: true,
      });

      let fulfillment: FulfillmentDTO | null;

      try {
        if (deps.shipFulfillmentWorkflow) {
          const shipped = await deps.workflows.execute(deps.shipFulfillmentWorkflow, {
            orderId,
            fulfillmentId,
            trackingNumber: body.trackingNumber,
          });
          fulfillment = shipped.output;
        } else {
          fulfillment = await deps.fulfillmentService.markShipped(
            fulfillmentId,
            body.trackingNumber,
            orderId,
          );
        }
      } catch (err) {
        throw new ZayHttpError(
          400,
          "INVALID_FULFILLMENT_STATE",
          err instanceof Error ? err.message : String(err),
        );
      }

      if (!fulfillment) {
        throw new ZayHttpError(404, "NOT_FOUND", "Fulfillment not found");
      }

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "fulfillment.shipped",
          actor,
          message: fulfillment.trackingNumber
            ? `Shipment dispatched (${fulfillment.trackingNumber})`
            : "Shipment dispatched",
          metadata: {
            fulfillmentId: fulfillment.id,
            trackingNumber: fulfillment.trackingNumber,
          },
        })
        .catch((err) => logNonCriticalError("order:routes", err));

      const order = await deps.orderService.retrieve(orderId);
      const hydratedOrder = order ? await syncFulfillmentAndCompletion(order, deps, actor) : null;

      return respond.ok(c, {
        order: hydratedOrder,
        fulfillment,
      });
    },
  );

  router.post(
    "/:id/fulfillments/:fulfillmentId/deliver",
    requirePermission(deps.rbac, "fulfillment:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const fulfillmentId = c.req.param("fulfillmentId");
      await assertOrderFulfillmentLinked(orderId, fulfillmentId, deps);

      let fulfillment: FulfillmentDTO | null;

      try {
        fulfillment = await deps.fulfillmentService.markDelivered(fulfillmentId, orderId);
      } catch (err) {
        throw new ZayHttpError(
          400,
          "INVALID_FULFILLMENT_STATE",
          err instanceof Error ? err.message : String(err),
        );
      }

      if (!fulfillment) {
        throw new ZayHttpError(404, "NOT_FOUND", "Fulfillment not found");
      }

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "fulfillment.delivered",
          actor,
          message: `Shipment ${fulfillment.id} delivered`,
          metadata: { fulfillmentId: fulfillment.id },
        })
        .catch((err) => logNonCriticalError("order:routes", err));

      const order = await deps.orderService.retrieve(orderId);
      const hydratedOrder = order ? await syncFulfillmentAndCompletion(order, deps, actor) : null;

      return respond.ok(c, {
        order: hydratedOrder,
        fulfillment,
      });
    },
  );

  router.post(
    "/:id/fulfillments/:fulfillmentId/cancel",
    requirePermission(deps.rbac, "fulfillment:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const fulfillmentId = c.req.param("fulfillmentId");
      await assertOrderFulfillmentLinked(orderId, fulfillmentId, deps);

      const existing = await deps.fulfillmentService.retrieve(fulfillmentId);

      if (!existing) {
        throw new ZayHttpError(404, "NOT_FOUND", "Fulfillment not found");
      }

      if (existing.status === "canceled") {
        throw new ZayHttpError(400, "ALREADY_CANCELED", "Fulfillment is already canceled");
      }

      const fulfillment = await deps.fulfillmentService.cancelFulfillment(fulfillmentId, orderId);
      const updatedOrder = await deps.orderService.decrementFulfilledQuantities(
        orderId,
        existing.items.map((i) => ({
          orderItemId: i.orderItemId,
          quantity: i.quantity,
        })),
      );

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "fulfillment.canceled",
          actor,
          message: `Fulfillment ${fulfillmentId} canceled`,
          metadata: { fulfillmentId },
        })
        .catch((err) => logNonCriticalError("order:routes", err));

      return respond.ok(c, {
        order: updatedOrder ? await hydrateOrder(updatedOrder, deps) : null,
        fulfillment,
      });
    },
  );

  router.post("/:id/returns", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, createOrderReturnSchema);
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;

    let orderReturn: Awaited<ReturnType<typeof deps.orderService.createReturn>>;

    try {
      orderReturn = await deps.orderService.createReturn(orderId, body, actor);
    } catch (err) {
      throw new ZayHttpError(400, "BAD_REQUEST", err instanceof Error ? err.message : String(err));
    }

    const order = await deps.orderService.retrieve(orderId);

    return respond.created(c, {
      return: orderReturn,
      order: order ? await hydrateOrder(order, deps) : null,
    });
  });

  router.post("/:id/cancel", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const existing = await deps.orderService.retrieve(orderId);

    if (!existing) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const hydratedExisting = await hydrateOrder(existing, deps);
    const restriction = getOrderCancelRestriction(hydratedExisting);

    if (restriction) {
      throw new ZayHttpError(409, "CONFLICT", restriction);
    }

    const body = await parseJsonBody(c, cancelOrderSchema, {
      allowEmpty: true,
    });
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
    const order = await deps.orderService.cancel(orderId, body.reason, actor);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    // Release any open inventory reservations for unshipped order items
    if (deps.inventoryService) {
      for (const item of existing.items) {
        const reservations = await deps.inventoryService
          .listReservations({ lineItemId: item.id })
          .catch(() => []);

        for (const reservation of reservations) {
          await deps.inventoryService
            .deleteReservation(reservation.id)
            .catch((err) => logNonCriticalError("order:cancel-release-reservation", err));
        }
      }
    }

    return respond.ok(c, { order: await hydrateOrder(order, deps) });
  });

  return router;
}

export function createOrderStoreRouter(deps: OrderRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const authUser = c.get("authUser");

    if (!authUser) {
      throw new ZayHttpError(
        401,
        "UNAUTHORIZED",
        "Customer authentication required to list orders",
      );
    }

    const pagination = parsePagination(c);
    const page = await deps.orderService.listPaginated({
      email: authUser.email,
      limit: pagination.limit,
      offset: pagination.offset,
    });
    const hydrated = await hydrateOrders(page.orders, deps);

    return respond.ok(c, {
      orders: hydrated,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.get("/:id", async (c) => {
    const order = await deps.orderService.retrieve(c.req.param("id"));

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const authUser = c.get("authUser");
    const principal = c.get("principal");
    const isAdmin = Boolean(principal);
    const isOwnerByEmail =
      Boolean(authUser?.email && order.email) &&
      authUser?.email.toLowerCase() === order.email?.toLowerCase();
    const guestToken = c.req.header("x-order-token") ?? c.req.query("token");
    const hasValidGuestToken = Boolean(
      deps.orderTokenSecret && verifyGuestOrderToken(order.id, guestToken, deps.orderTokenSecret),
    );

    if (!isAdmin && !isOwnerByEmail && !hasValidGuestToken) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    return respond.ok(c, { order: await hydrateOrder(order, deps) });
  });

  return router;
}
