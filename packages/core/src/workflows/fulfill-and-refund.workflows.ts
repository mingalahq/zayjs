import { type LinkRegistry, orderFulfillmentLink } from "@zay/db/internal";
import type {
  EventBusLike,
  FulfillmentDTO,
  FulfillmentItemSnapshot,
  OrderDTO,
  PaymentCollectionDTO,
  PaymentRefundDTO,
} from "@zay/types";
import type { FulfillmentService } from "../modules/fulfillment/service.js";
import { resolvePrioritizedLocationIds } from "../modules/inventory/allocator.js";
import type { InventoryService } from "../modules/inventory/service.js";
import type { OrderService } from "../modules/order/service.js";
import type { PaymentService } from "../modules/payment/service.js";
import type { StockLocationService } from "../modules/stock-location/service.js";
import { createStep, createWorkflow, stepResponse } from "../workflow/engine.js";

export interface FulfillmentWorkflowDeps {
  orderService: OrderService;
  fulfillmentService: FulfillmentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
  inventoryService?: InventoryService;
  stockLocationService?: StockLocationService;
}

export interface CreateFulfillmentWorkflowInput {
  orderId: string;
  locationId?: string | null;
  providerId?: string;
  items?: Array<{ orderItemId: string; quantity: number }>;
}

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
      await deps.linkRegistry.createLink(orderFulfillmentLink, input.order.id, fulfillment.id);

      return stepResponse(fulfillment, {
        orderId: input.order.id,
        fulfillmentId: fulfillment.id,
      });
    },
    async (comp) => {
      await deps.linkRegistry.dismissLink(orderFulfillmentLink, comp.orderId, comp.fulfillmentId);
      await deps.fulfillmentService.cancelFulfillment(comp.fulfillmentId);
    },
  );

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

      const requested =
        input.items && input.items.length > 0
          ? input.items
          : order.items
              .filter((i) => i.quantity - i.fulfilledQuantity > 0)
              .map((i) => ({
                orderItemId: i.id,
                quantity: i.quantity - i.fulfilledQuantity,
              }));

      if (requested.length === 0) {
        throw new Error("No remaining unfulfilled items on this order");
      }

      const snapshots: FulfillmentItemSnapshot[] = requested.map((req) => {
        const line = order.items.find((i) => i.id === req.orderItemId);

        if (!line) {
          throw new Error(`Order item "${req.orderItemId}" not found`);
        }

        return {
          orderItemId: line.id,
          variantId: line.variantId,
          sku: line.sku,
          title: line.title,
          quantity: req.quantity,
        };
      });

      let resolvedLocationId: string | null = input.locationId ?? null;

      if (!resolvedLocationId && deps.inventoryService) {
        const firstLineId = requested[0]?.orderItemId;

        if (firstLineId) {
          const lineRes = await deps.inventoryService.listReservations({
            lineItemId: firstLineId,
          });
          resolvedLocationId = lineRes[0]?.locationId ?? null;
        }
      }

      if (!resolvedLocationId && deps.stockLocationService) {
        const ordered = await resolvePrioritizedLocationIds({
          salesChannelId: order.salesChannelId,
          linkRegistry: deps.linkRegistry,
          stockLocationService: deps.stockLocationService,
        });
        resolvedLocationId = ordered[0] ?? null;
      }

      const fulfillment = await helper.runStep(createShipmentStep, {
        order,
        providerId: input.providerId ?? "flat-rate",
        locationId: resolvedLocationId,
        snapshots,
      });

      const updatedOrder =
        (await deps.orderService.incrementFulfilledQuantities(order.id, requested)) ?? order;

      await deps.events.emit("fulfillment.created", {
        shipmentId: fulfillment.id,
        orderId: order.id,
      });

      return { order: updatedOrder, fulfillment };
    },
    [createShipmentStep],
  );
}

export interface ShipFulfillmentWorkflowInput {
  orderId: string;
  fulfillmentId: string;
  trackingNumber?: string;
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
        records: committed.records,
      });
    },
    async (comp) => {
      if (comp.committed) {
        await deps.fulfillmentService.rollbackStockForShipment(comp.fulfillmentId, comp.records);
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

export interface RefundWorkflowDeps {
  orderService: OrderService;
  paymentService: PaymentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
}

export interface RefundPaymentWorkflowInput {
  orderId: string;
  paymentId?: string;
  amount: number;
  reason?: string;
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

      let targetPaymentId = input.paymentId;

      if (!targetPaymentId) {
        const { map } = await deps.linkRegistry.findLinkedIds("order", "payment_collection", [
          order.id,
        ]);
        const colIds = map.get(order.id) ?? [];
        const cols = await deps.paymentService.findCollectionsByIds(colIds);
        targetPaymentId = cols.flatMap((c) => c.payments)[0]?.id;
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
        (await deps.orderService.updateStatuses(order.id, {
          paymentStatus: collection.status,
        })) ?? order;

      await deps.events.emit("order.refunded", {
        orderId: order.id,
        paymentId: targetPaymentId,
        amount: input.amount,
      });

      return { order: updatedOrder, collection, refund };
    },
    [executeRefundStep],
  );
}
