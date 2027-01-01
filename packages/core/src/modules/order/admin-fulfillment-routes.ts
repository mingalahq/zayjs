import { respond } from "@zay/module-sdk";
import {
  createOrderFulfillmentSchema,
  type FulfillmentDTO,
  type OrderDTO,
  type OrderFulfillmentStatus,
  shipFulfillmentSchema,
  WorkflowExecutionError,
} from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody, toWorkflowHttpError, ZayHttpError } from "#http/utils";
import { logNonCriticalError } from "#kernel/logger";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { OrderAdminRouteDeps } from "./admin-routes.js";
import { hydrateOrder } from "./order-hydration.js";

async function assertOrderFulfillmentLinked(
  orderId: string,
  fulfillmentId: string,
  deps: OrderAdminRouteDeps,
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

export async function syncFulfillmentAndCompletion(
  order: OrderDTO,
  deps: OrderAdminRouteDeps,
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
    .catch((err) => logNonCriticalError("order:admin-routes", err));

  return completed ? await hydrateOrder(completed, deps) : { ...current, status: "completed" };
}

export function createOrderFulfillmentAdminRouter(deps: OrderAdminRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();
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
        .catch((err) => logNonCriticalError("order:admin-routes", err));

      return respond.created(c, {
        order: await hydrateOrder(res.output.order, deps),
        fulfillment: res.output.fulfillment,
      });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw toWorkflowHttpError(err, "FULFILLMENT_FAILED");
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
        if (err instanceof WorkflowExecutionError) {
          throw toWorkflowHttpError(err, "INVALID_FULFILLMENT_STATE");
        }

        if (err instanceof ZayHttpError) {
          throw err;
        }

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
        .catch((err) => logNonCriticalError("order:admin-routes", err));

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
        if (err instanceof WorkflowExecutionError) {
          throw toWorkflowHttpError(err, "INVALID_FULFILLMENT_STATE");
        }

        if (err instanceof ZayHttpError) {
          throw err;
        }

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
        .catch((err) => logNonCriticalError("order:admin-routes", err));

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
        .catch((err) => logNonCriticalError("order:admin-routes", err));

      return respond.ok(c, {
        order: updatedOrder ? await hydrateOrder(updatedOrder, deps) : null,
        fulfillment,
      });
    },
  );

  return router;
}
