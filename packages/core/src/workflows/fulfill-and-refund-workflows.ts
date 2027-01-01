import { orderFulfillmentLink } from "@zay/db/internal";
import type {
  FulfillmentDTO,
  FulfillmentItemSnapshot,
  OrderDTO,
  PaymentCollectionDTO,
  PaymentRefundDTO,
} from "@zay/types";
import { nonCriticalError } from "#kernel/logger";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import { resolvePrioritizedLocationIds } from "#modules/inventory/allocator";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";
import type {
  CreateFulfillmentWorkflowInput,
  FulfillmentWorkflowDeps,
  RefundPaymentWorkflowInput,
  RefundWorkflowDeps,
  ShipFulfillmentWorkflowInput,
} from "./types.js";

/**
 * Saga Workflow (`createFulfillmentWorkflow`) supporting split shipments across warehouses.
 */
export function buildCreateFulfillmentWorkflow(deps: FulfillmentWorkflowDeps) {
  const createShipmentStep = createStep(
    "create-shipment-step",
    async (input: {
      order: OrderDTO;
      providerId: string;
      locationId: string | null;
      snapshots: FulfillmentItemSnapshot[];
    }) => {
      const fulfillment = await deps.fulfillmentService.createShipment({
        orderId: input.order.id,
        providerId: input.providerId,
        locationId: input.locationId,
        items: input.snapshots,
        shippingAddress: input.order.shippingAddress,
      });

      try {
        await deps.linkRegistry.createLink(orderFulfillmentLink, input.order.id, fulfillment.id);
      } catch (err) {
        await deps.fulfillmentService
          .cancelFulfillment(fulfillment.id, input.order.id)
          .catch((cleanupErr) => nonCriticalError("workflow:fulfill-and-refund", cleanupErr));

        throw err;
      }

      return stepResponse(fulfillment, {
        orderId: input.order.id,
        fulfillmentId: fulfillment.id,
      });
    },
    async (comp) => {
      await deps.linkRegistry.dismissLink(orderFulfillmentLink, comp.orderId, comp.fulfillmentId);
      await deps.fulfillmentService.cancelFulfillment(comp.fulfillmentId, comp.orderId);
    },
  );

  const incrementFulfilledQuantitiesStep = createStep(
    "increment-fulfilled-quantities-step",
    async (input: {
      orderId: string;
      updates: Array<{ orderItemId: string; quantity: number }>;
    }) => {
      const updatedOrder = await deps.orderService.incrementFulfilledQuantities(
        input.orderId,
        input.updates,
      );

      return stepResponse(updatedOrder, {
        orderId: input.orderId,
        updates: input.updates,
      });
    },
    async (comp) => {
      await deps.orderService.decrementFulfilledQuantities(comp.orderId, comp.updates);
    },
  );

  function buildFulfillmentSnapshots(
    order: OrderDTO,
    inputItems: CreateFulfillmentWorkflowInput["items"],
  ): {
    requested: Array<{ orderItemId: string; quantity: number }>;
    snapshots: FulfillmentItemSnapshot[];
    aggregatedUpdates: Array<{ orderItemId: string; quantity: number }>;
  } {
    const requested =
      inputItems && inputItems.length > 0
        ? inputItems
        : order.items
            .filter((i) => i.quantity - i.fulfilledQuantity > 0)
            .map((i) => ({
              orderItemId: i.id,
              quantity: i.quantity - i.fulfilledQuantity,
            }));

    if (requested.length === 0) {
      throw new Error("No remaining unfulfilled items on this order");
    }

    const aggregatedByItem = new Map<string, number>();

    for (const req of requested) {
      aggregatedByItem.set(
        req.orderItemId,
        (aggregatedByItem.get(req.orderItemId) ?? 0) + req.quantity,
      );
    }

    const snapshots: FulfillmentItemSnapshot[] = [];

    for (const [orderItemId, totalQty] of aggregatedByItem.entries()) {
      const line = order.items.find((i) => i.id === orderItemId);

      if (!line) {
        throw new Error(`Order item "${orderItemId}" not found`);
      }

      const remaining = line.quantity - line.fulfilledQuantity;

      if (totalQty <= 0 || totalQty > remaining) {
        throw new Error(
          `Fulfillment quantity (${totalQty}) exceeds remaining unfulfilled quantity (${remaining}) for "${line.title}"`,
        );
      }

      snapshots.push({
        orderItemId: line.id,
        variantId: line.variantId,
        sku: line.sku,
        title: line.title,
        quantity: totalQty,
      });
    }

    const aggregatedUpdates = Array.from(aggregatedByItem.entries()).map(
      ([orderItemId, quantity]) => ({ orderItemId, quantity }),
    );

    return { requested, snapshots, aggregatedUpdates };
  }

  async function resolveFulfillmentLocationId(
    order: OrderDTO,
    requested: Array<{ orderItemId: string; quantity: number }>,
    explicitLocationId: string | null | undefined,
  ): Promise<string | null> {
    if (explicitLocationId) {
      return explicitLocationId;
    }

    const firstLineId = requested[0]?.orderItemId;

    if (deps.inventoryService && firstLineId) {
      const lineRes = await deps.inventoryService.listReservations({ lineItemId: firstLineId });
      if (lineRes[0]?.locationId) {
        return lineRes[0].locationId;
      }
    }

    if (deps.stockLocationService) {
      const ordered = await resolvePrioritizedLocationIds({
        salesChannelId: order.salesChannelId,
        linkRegistry: deps.linkRegistry,
        stockLocationService: deps.stockLocationService,
      });
      return ordered[0] ?? null;
    }

    return null;
  }

  return createWorkflow(
    "createFulfillment",
    async (
      input: CreateFulfillmentWorkflowInput,
      helper,
    ): Promise<{ order: OrderDTO; fulfillment: FulfillmentDTO }> => {
      const order = await deps.orderService.retrieve(input.orderId);

      if (!order) {
        throw new Error(`Order "${input.orderId}" not found`);
      }

      if (order.status === "canceled" || order.status === "archived") {
        throw new Error(`Cannot fulfill ${order.status} order "${order.id}"`);
      }

      const { requested, snapshots, aggregatedUpdates } = buildFulfillmentSnapshots(
        order,
        input.items,
      );
      const resolvedLocationId = await resolveFulfillmentLocationId(
        order,
        requested,
        input.locationId,
      );

      const updatedOrder =
        (await helper.runStep(incrementFulfilledQuantitiesStep, {
          orderId: order.id,
          updates: aggregatedUpdates,
        })) ?? order;

      const fulfillment = await helper.runStep(createShipmentStep, {
        order: updatedOrder,
        providerId: input.providerId ?? "flat-rate",
        locationId: resolvedLocationId,
        snapshots,
      });

      await deps.events
        .emit("fulfillment.created", {
          shipmentId: fulfillment.id,
          orderId: order.id,
        })
        .catch((err) => nonCriticalError("workflow:create-fulfillment:emit", err));

      return { order: updatedOrder, fulfillment };
    },
    [incrementFulfilledQuantitiesStep, createShipmentStep],
  );
}

/**
 * Durable Saga Workflow (`shipFulfillment`) separating inventory commitment
 * (`commit-shipment-stock-step` with retry + compensation) from shipment status transition.
 */
export function buildShipFulfillmentWorkflow(deps: { fulfillmentService: FulfillmentService }) {
  const commitStockStep = createStep(
    "commit-shipment-stock-step",
    async (input: { fulfillmentId: string }) => {
      const committed = await deps.fulfillmentService.commitStockForShipment(input.fulfillmentId);
      return stepResponse(committed, {
        fulfillmentId: input.fulfillmentId,
        committed: committed.committed,
      });
    },
    async (comp) => {
      if (comp.committed) {
        await deps.fulfillmentService.rollbackStockForShipment(comp.fulfillmentId);
      }
    },
    { maxRetries: 2, retryDelayMs: 50 },
  );

  const transitionShippedStep = createStep(
    "mark-fulfillment-shipped-step",
    async (input: ShipFulfillmentWorkflowInput) => {
      const shipped = await deps.fulfillmentService.transitionToShipped(
        input.fulfillmentId,
        input.trackingNumber,
        input.orderId,
      );

      if (!shipped) {
        throw new Error(`Fulfillment "${input.fulfillmentId}" not found`);
      }

      return stepResponse(shipped);
    },
  );

  return createWorkflow(
    "shipFulfillment",
    async (input: ShipFulfillmentWorkflowInput, helper): Promise<FulfillmentDTO> => {
      await helper.runStep(commitStockStep, { fulfillmentId: input.fulfillmentId });
      return helper.runStep(transitionShippedStep, input);
    },
    [commitStockStep, transitionShippedStep],
  );
}

/**
 * Saga Workflow (`refundPaymentWorkflow`) supporting partial and full refunds.
 */
export function buildRefundPaymentWorkflow(deps: RefundWorkflowDeps) {
  const executeRefundStep = createStep(
    "execute-refund-step",
    async (input: { paymentId: string; amount: number; reason?: string }) => {
      const result = await deps.paymentService.refundPayment(
        input.paymentId,
        input.amount,
        input.reason,
      );

      return stepResponse(result);
    },
  );

  const updateOrderPaymentStatusStep = createStep(
    "update-order-payment-status-step",
    async (input: { orderId: string; paymentStatus: PaymentCollectionDTO["status"] }) => {
      const updated = await deps.orderService.updateStatuses(input.orderId, {
        paymentStatus: input.paymentStatus,
      });

      return stepResponse(updated);
    },
    undefined,
    { maxRetries: 2, retryDelayMs: 50 },
  );

  return createWorkflow(
    "refundPayment",
    async (
      input: RefundPaymentWorkflowInput,
      helper,
    ): Promise<{
      order: OrderDTO;
      collection: PaymentCollectionDTO;
      refund: PaymentRefundDTO;
    }> => {
      const order = await deps.orderService.retrieve(input.orderId);

      if (!order) {
        throw new Error(`Order "${input.orderId}" not found`);
      }

      const { map } = await deps.linkRegistry.findLinkedIds("order", "payment_collection", [
        order.id,
      ]);
      const colIds = map.get(order.id) ?? [];
      const cols = await deps.paymentService.findCollectionsByIds(colIds);
      const orderPayments = cols.flatMap((c) => c.payments);

      let targetPaymentId: string | undefined;

      if (input.paymentId) {
        const matched = orderPayments.find((p) => p.id === input.paymentId);

        if (!matched) {
          throw new Error(`Payment "${input.paymentId}" does not belong to order "${order.id}"`);
        }

        targetPaymentId = matched.id;
      } else {
        targetPaymentId =
          orderPayments.find((p) => p.capturedAmount > p.refundedAmount)?.id ??
          orderPayments[0]?.id;
      }

      if (!targetPaymentId) {
        throw new Error(`No payment found for order "${order.id}"`);
      }

      const { collection, refund } = await helper.runStep(executeRefundStep, {
        paymentId: targetPaymentId,
        amount: input.amount,
        reason: input.reason,
      });

      const updatedOrder =
        (await helper.runStep(updateOrderPaymentStatusStep, {
          orderId: order.id,
          paymentStatus: collection.status,
        })) ?? order;

      await deps.events
        .emit("order.refunded", {
          orderId: order.id,
          paymentId: targetPaymentId,
          amount: input.amount,
        })
        .catch((err) => nonCriticalError("workflow:refund-payment:emit", err));

      return { order: updatedOrder, collection, refund };
    },
    [executeRefundStep, updateOrderPaymentStatusStep],
  );
}
