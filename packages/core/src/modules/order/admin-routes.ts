import type { LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createOrderNoteSchema,
  createOrderReturnSchema,
  type FulfillmentDTO,
  type OrderDTO,
  type PaymentCollectionDTO,
  type PaymentRefundDTO,
  type RbacServiceLike,
  refundOrderSchema,
  type WorkflowDefinition,
  WorkflowExecutionError,
} from "@zay/types";
import { Hono } from "hono";
import {
  BadRequestError,
  parseDateRangeQuery,
  parseJsonBody,
  parsePagination,
  toWorkflowHttpError,
  ZayHttpError,
} from "#http/utils";
import { logNonCriticalError } from "#kernel/logger";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import type { InventoryService } from "#modules/inventory/inventory-service";
import type { PaymentService } from "#modules/payment/payment-service";
import { type AuditLogService, computeFieldDiff } from "#modules/platform/audit-log-service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type {
  CreateFulfillmentWorkflowInput,
  RefundPaymentWorkflowInput,
  ShipFulfillmentWorkflowInput,
} from "#workflows/types";
import {
  createOrderFulfillmentAdminRouter,
  syncFulfillmentAndCompletion,
} from "./admin-fulfillment-routes.js";
import { hydrateOrder, hydrateOrders, type OrderHydrationDeps } from "./order-hydration.js";
import { cancelOrderSchema, capturePaymentSchema } from "./order-schemas.js";
import { getOrderCancelRestriction, type OrderService } from "./order-service.js";

export { hydrateOrder, hydrateOrders, type OrderHydrationDeps };

export interface OrderAdminRouteDeps {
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
  auditLogService?: AuditLogService;
  /** Secret used to verify signed guest order confirmation tokens on `GET /store/orders/:id`. */
  orderTokenSecret?: string;
}

function resolveCapturePaymentId(
  orderPayments: Array<{ id: string }>,
  orderId: string,
  requestedPaymentId?: string,
): string {
  if (requestedPaymentId) {
    const matched = orderPayments.find((p) => p.id === requestedPaymentId);

    if (!matched) {
      throw new ZayHttpError(
        404,
        "NOT_FOUND",
        `Payment "${requestedPaymentId}" does not belong to order "${orderId}"`,
      );
    }

    return matched.id;
  }

  const firstId = orderPayments[0]?.id;

  if (!firstId) {
    throw new ZayHttpError(400, "BAD_REQUEST", "No payment to capture");
  }

  return firstId;
}

async function releaseOrderReservations(
  inventoryService: InventoryService,
  existing: OrderDTO,
): Promise<void> {
  const releasedIds = new Set<string>();
  const metadataResIds = Array.isArray(existing.metadata?.reservationIds)
    ? existing.metadata.reservationIds.filter((id): id is string => typeof id === "string")
    : [];

  for (const resId of metadataResIds) {
    releasedIds.add(resId);
    await inventoryService
      .deleteReservation(resId)
      .catch((err) => logNonCriticalError("order:cancel-release-reservation", err));
  }

  for (const item of existing.items) {
    const reservations = await inventoryService
      .listReservations({ lineItemId: item.id })
      .catch(() => []);

    for (const reservation of reservations) {
      if (releasedIds.has(reservation.id)) {
        continue;
      }

      releasedIds.add(reservation.id);
      await inventoryService
        .deleteReservation(reservation.id)
        .catch((err) => logNonCriticalError("order:cancel-release-reservation", err));
    }
  }
}

async function voidUncapturedCollections(
  paymentService: PaymentService,
  collections: PaymentCollectionDTO[],
): Promise<boolean> {
  let voidedAny = false;

  for (const col of collections) {
    if (col.capturedAmount !== 0 || col.status === "canceled") {
      continue;
    }

    const primaryPayment = col.payments[0];

    if (!primaryPayment) {
      continue;
    }

    const voided = await paymentService
      .cancelCollection(col.id, primaryPayment.providerId, primaryPayment.externalTransactionId)
      .catch((err) => {
        logNonCriticalError("order:cancel-void-payment", err);
        return null;
      });

    if (voided) {
      voidedAny = true;
    }
  }

  return voidedAny;
}

export function createOrderAdminRouter(deps: OrderAdminRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const pagination = parsePagination(c);
    const paymentStatus = c.req.query("payment_status")?.trim() || undefined;
    const fulfillmentStatus = c.req.query("fulfillment_status")?.trim() || undefined;
    const regionId = c.req.query("region_id")?.trim() || undefined;
    const salesChannelId = c.req.query("sales_channel_id")?.trim() || undefined;
    const customerId = c.req.query("customer_id")?.trim() || undefined;
    const createdRange = parseDateRangeQuery(c, "created");
    const updatedRange = parseDateRangeQuery(c, "updated");

    const page = await deps.orderService.listPaginated({
      q: pagination.q,
      status: pagination.status,
      paymentStatus,
      fulfillmentStatus,
      regionId,
      salesChannelId,
      customerId,
      createdAfter: createdRange.after,
      createdBefore: createdRange.before,
      updatedAfter: updatedRange.after,
      updatedBefore: updatedRange.before,
      limit: pagination.limit,
      offset: pagination.offset,
      sort: pagination.sort,
      direction: pagination.direction,
    });

    const hydrated = await hydrateOrders(page.orders, deps);

    return respond.ok(c, {
      orders: hydrated,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.get("/events", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const customerId = c.req.query("customer_id")?.trim();

    if (!customerId) {
      throw new ZayHttpError(400, "VALIDATION_ERROR", "customer_id query parameter is required");
    }

    const pagination = parsePagination(c);
    const page = await deps.orderService.listCustomerEvents(customerId, {
      limit: pagination.limit,
      offset: pagination.offset,
    });

    return respond.ok(c, page);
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

  router.post("/:id/capture", requirePermission(deps.rbac, "orders:capture"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    if (order.status === "canceled" || order.status === "archived") {
      throw new ZayHttpError(409, "CONFLICT", `Cannot capture payment for ${order.status} order`);
    }

    const body = await parseJsonBody(c, capturePaymentSchema, {
      allowEmpty: true,
    });
    const hydrated = await hydrateOrder(order, deps);
    const orderPayments = hydrated.paymentCollections?.flatMap((col) => col.payments) ?? [];
    const targetPaymentId = resolveCapturePaymentId(orderPayments, orderId, body.paymentId);

    let collection: PaymentCollectionDTO;

    try {
      collection = await deps.paymentService.capturePayment(targetPaymentId, body.amount);
    } catch (err) {
      if (err instanceof ZayHttpError) {
        throw err;
      }

      throw new BadRequestError(err instanceof Error ? err.message : String(err), {
        cause: err,
      });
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
      .catch((err) => logNonCriticalError("order:admin-routes", err));

    const hydratedAfterCapture = await syncFulfillmentAndCompletion(updated, deps, actor);

    if (deps.auditLogService) {
      await deps.auditLogService.recordFromContext(c, {
        action: "order.captured",
        resourceType: "order",
        resourceId: orderId,
        resourceLabel: `#${String(updated.displayId).padStart(4, "0")}`,
        diff: computeFieldDiff(
          { paymentStatus: order.paymentStatus },
          { paymentStatus: updated.paymentStatus },
          {
            metadata: {
              paymentId: targetPaymentId,
              amount: body.amount ?? collection.capturedAmount,
              currencyCode: updated.currencyCode,
            },
          },
        ),
      });
    }

    return respond.ok(c, {
      order: hydratedAfterCapture,
      payment_collection: collection,
    });
  });

  router.post("/:id/refund", requirePermission(deps.rbac, "orders:refund"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, refundOrderSchema);
    const beforeOrder = deps.auditLogService ? await deps.orderService.retrieve(orderId) : null;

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
        .catch((err) => logNonCriticalError("order:admin-routes", err));

      if (deps.auditLogService) {
        const afterOrder = res.output.order;
        const afterRefundedAmount = res.output.collection.refundedAmount;
        const beforeRefundedAmount = Math.max(0, afterRefundedAmount - res.output.refund.amount);
        await deps.auditLogService.recordFromContext(c, {
          action: "order.refunded",
          resourceType: "order",
          resourceId: orderId,
          resourceLabel: `#${String(afterOrder.displayId).padStart(4, "0")}`,
          diff: computeFieldDiff(
            {
              paymentStatus: beforeOrder?.paymentStatus ?? null,
              refundedAmount: beforeRefundedAmount,
            },
            {
              paymentStatus: afterOrder.paymentStatus,
              refundedAmount: afterRefundedAmount,
            },
            {
              metadata: {
                refundId: res.output.refund.id,
                paymentId: body.paymentId,
                amount: res.output.refund.amount,
                currencyCode: afterOrder.currencyCode,
                reason: body.reason ?? null,
              },
            },
          ),
        });
      }

      return respond.ok(c, {
        order: await hydrateOrder(res.output.order, deps),
        refund: res.output.refund,
        payment_collection: res.output.collection,
      });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw toWorkflowHttpError(err, "REFUND_FAILED");
      }

      throw err;
    }
  });

  router.route("/", createOrderFulfillmentAdminRouter(deps));

  router.post("/:id/returns", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, createOrderReturnSchema);
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;

    let orderReturn: Awaited<ReturnType<typeof deps.orderService.createReturn>>;

    try {
      orderReturn = await deps.orderService.createReturn(orderId, body, actor);
    } catch (err) {
      if (err instanceof ZayHttpError) {
        throw err;
      }

      throw new BadRequestError(err instanceof Error ? err.message : String(err), {
        cause: err,
      });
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

    if (deps.inventoryService) {
      await releaseOrderReservations(deps.inventoryService, existing);
    }

    const voidedAnyCollection = await voidUncapturedCollections(
      deps.paymentService,
      hydratedExisting.paymentCollections ?? [],
    );

    if (voidedAnyCollection && order.paymentStatus !== "canceled") {
      const updatedPaymentStatus = await deps.orderService.updateStatuses(orderId, {
        paymentStatus: "canceled",
      });

      if (updatedPaymentStatus) {
        order.paymentStatus = updatedPaymentStatus.paymentStatus;
      }
    }

    if (deps.auditLogService) {
      await deps.auditLogService.recordFromContext(c, {
        action: "order.canceled",
        resourceType: "order",
        resourceId: orderId,
        resourceLabel: `#${String(order.displayId).padStart(4, "0")}`,
        diff: computeFieldDiff(
          { status: existing.status, paymentStatus: existing.paymentStatus },
          { status: order.status, paymentStatus: order.paymentStatus },
          { metadata: { reason: body.reason ?? null } },
        ),
      });
    }

    return respond.ok(c, { order: await hydrateOrder(order, deps) });
  });

  return router;
}
