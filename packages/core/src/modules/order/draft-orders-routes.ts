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
import type { PaymentService } from "#modules/payment/service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { OrderService } from "./service.js";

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
          .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));
      }

      await deps.paymentService
        .cancelCollection(collection.id, payment.providerId, payment.externalTransactionId)
        .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));

      if (createdOrder) {
        await deps.orderService
          .updateStatuses(createdOrder.id, {
            status: "canceled",
            paymentStatus: "canceled",
          })
          .catch((cleanupErr) => logNonCriticalError("order:draft-orders-routes", cleanupErr));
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
