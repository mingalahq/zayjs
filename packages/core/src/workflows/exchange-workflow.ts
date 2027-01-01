import { orderFulfillmentLink, orderPaymentCollectionLink } from "@zay/db/internal";
import type {
  CreateOrderExchangeInput,
  FulfillmentDTO,
  OrderDTO,
  OrderExchangeAdditionalItemDTO,
  OrderExchangeDTO,
  OrderReturnDTO,
  PaymentCollectionDTO,
  WorkflowRunHelper,
} from "@zay/types";
import { ForbiddenError } from "#http/utils";
import { nonCriticalError } from "#kernel/logger";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";
import {
  buildAtomicAllocationRequests,
  resolvePrioritizedLocationIds,
} from "../modules/inventory/allocator.js";
import { createAllocateAndReserveStep } from "../modules/inventory/inventory-service.js";
import {
  type ExchangeClaimWorkflowDeps,
  resolveAdditionalItems,
  resolveRefundTargetPaymentId,
} from "./exchange-claim-shared.js";

/**
 * Hardened Saga Workflow (`createOrderExchange`):
 * 1. Validate order & returnable item quantities
 * 2. Atomically allocate & reserve replacement stock across prioritized warehouses (compensate: release reservations)
 * 3. Create return record & increment returnedQuantity inside a workflow step (compensate: cancelReturn + restore returnedQuantity)
 * 4. Create replacement fulfillment if requested (compensate: dismiss link + cancelFulfillment)
 * 5. Settle price difference (+collection or -refund) with LIFO compensation
 * 6. Persist exchange record (compensate: cancel exchange)
 */
export function buildCreateOrderExchangeWorkflow(deps: ExchangeClaimWorkflowDeps) {
  const reserveStep = createAllocateAndReserveStep(deps.inventoryService);

  const createReturnStep = createStep(
    "exchange-create-return-step",
    async (input: {
      orderId: string;
      items: Array<{ orderItemId: string; quantity: number }>;
      reason?: string;
      actor?: string | null;
    }) => {
      const orderReturn = await deps.orderService.createReturn(
        input.orderId,
        {
          items: input.items,
          reason: input.reason,
        },
        input.actor,
        { requireFulfilled: false },
      );

      return stepResponse(orderReturn, {
        orderId: input.orderId,
        returnId: orderReturn.id,
      });
    },
    async (comp) => {
      await deps.orderService.cancelReturn(comp.orderId, comp.returnId);
    },
  );

  const fulfillmentStep = createStep(
    "exchange-fulfillment-step",
    async (input: {
      order: OrderDTO;
      items: OrderExchangeAdditionalItemDTO[];
      locationId: string | null;
      providerId: string;
    }) => {
      const fulfillment = await deps.fulfillmentService.createShipment({
        orderId: input.order.id,
        providerId: input.providerId,
        locationId: input.locationId,
        items: input.items.map((i, idx) => ({
          orderItemId: `exch_item_${idx}_${i.variantId}`,
          variantId: i.variantId,
          sku: i.sku ?? null,
          title: i.title,
          quantity: i.quantity,
        })),
        shippingAddress: input.order.shippingAddress,
      });
      await deps.linkRegistry.createLink(orderFulfillmentLink, input.order.id, fulfillment.id);

      return stepResponse(fulfillment, {
        orderId: input.order.id,
        fulfillmentId: fulfillment.id,
      });
    },
    async (comp) => {
      await deps.linkRegistry
        .dismissLink(orderFulfillmentLink, comp.orderId, comp.fulfillmentId)
        .catch((err) => nonCriticalError("workflow:exchange-claim", err));
      await deps.fulfillmentService.cancelFulfillment(comp.fulfillmentId, comp.orderId);
    },
  );

  const settleDifferenceStep = createStep(
    "exchange-settle-difference-step",
    async (input: {
      order: OrderDTO;
      differenceAmount: number;
      autoSettlePayment: boolean;
      paymentProviderId?: string;
    }) => {
      let paymentCollection: PaymentCollectionDTO | null = null;
      let paymentProviderUsed = input.paymentProviderId ?? "manual";
      let externalTxId = "";

      if (input.differenceAmount > 0 && input.autoSettlePayment) {
        const auth = await deps.paymentService.authorizeCollection({
          amount: input.differenceAmount,
          currencyCode: input.order.currencyCode,
          referenceId: input.order.id,
          providerId: input.paymentProviderId,
        });
        paymentCollection = auth.collection;
        paymentProviderUsed = auth.payment.providerId;
        externalTxId = auth.payment.externalTransactionId;

        try {
          await deps.linkRegistry.createLink(
            orderPaymentCollectionLink,
            input.order.id,
            auth.collection.id,
          );
        } catch (err) {
          await deps.paymentService
            .cancelCollection(
              auth.collection.id,
              auth.payment.providerId,
              auth.payment.externalTransactionId,
            )
            .catch((cleanupErr) => nonCriticalError("workflow:exchange-claim", cleanupErr));

          throw err;
        }
      }

      return stepResponse(
        {
          paymentCollectionId: paymentCollection?.id ?? null,
        },
        {
          orderId: input.order.id,
          collectionId: paymentCollection?.id ?? null,
          providerId: paymentProviderUsed,
          externalTxId,
        },
      );
    },
    async (comp) => {
      if (comp.collectionId) {
        await deps.linkRegistry
          .dismissLink(orderPaymentCollectionLink, comp.orderId, comp.collectionId)
          .catch((err) => nonCriticalError("workflow:exchange-claim", err));
        await deps.paymentService.cancelCollection(
          comp.collectionId,
          comp.providerId,
          comp.externalTxId,
        );
      }
    },
  );

  const persistExchangeStep = createStep(
    "exchange-persist-step",
    async (input: {
      orderId: string;
      status: OrderExchangeDTO["status"];
      returnId: string;
      fulfillmentId: string | null;
      returnItems: CreateOrderExchangeInput["returnItems"];
      additionalItems: OrderExchangeAdditionalItemDTO[];
      differenceAmount: number;
      paymentCollectionId: string | null;
      refundId: string | null;
      note: string | null;
      reservationIds: string[];
    }) => {
      const exchange = await deps.orderLifecycleRepo.createExchange({
        orderId: input.orderId,
        status: input.status,
        returnId: input.returnId,
        fulfillmentId: input.fulfillmentId,
        returnItems: input.returnItems,
        additionalItems: input.additionalItems,
        differenceAmount: input.differenceAmount,
        paymentCollectionId: input.paymentCollectionId,
        refundId: input.refundId,
        note: input.note,
        metadata: {
          reservationIds: input.reservationIds,
        },
      });

      return stepResponse(exchange, { exchangeId: exchange.id });
    },
    async (comp) => {
      await deps.orderLifecycleRepo.updateExchange(comp.exchangeId, { status: "canceled" });
    },
  );

  const refundDifferenceStep = createStep(
    "exchange-refund-difference-step",
    async (input: { orderId: string; exchangeId: string; refundAmount: number }) => {
      const targetPaymentId = await resolveRefundTargetPaymentId(
        input.orderId,
        deps.linkRegistry,
        deps.paymentService,
      );

      if (!targetPaymentId) {
        return stepResponse<{ refundId: string | null }>({ refundId: null });
      }

      const refundRes = await deps.paymentService.refundPayment(
        targetPaymentId,
        input.refundAmount,
        "Order exchange price difference refund",
      );

      await deps.orderService
        .updateStatuses(input.orderId, { paymentStatus: refundRes.collection.status })
        .catch((err) => nonCriticalError("workflow:exchange:payment-status", err));

      await deps.orderLifecycleRepo.updateExchange(input.exchangeId, {
        refundId: refundRes.refund.id,
      });

      return stepResponse({ refundId: refundRes.refund.id });
    },
  );

  function calculateValidatedReturnTotal(
    order: OrderDTO,
    returnItems: CreateOrderExchangeInput["returnItems"],
  ): number {
    const aggregatedReturnQty = new Map<string, number>();

    for (const reqRet of returnItems) {
      if (reqRet.quantity <= 0) {
        throw new Error(`Return quantity must be positive for order item "${reqRet.orderItemId}"`);
      }

      aggregatedReturnQty.set(
        reqRet.orderItemId,
        (aggregatedReturnQty.get(reqRet.orderItemId) ?? 0) + reqRet.quantity,
      );
    }

    let returnTotal = 0;

    for (const [orderItemId, totalQty] of aggregatedReturnQty.entries()) {
      const line = order.items.find((i) => i.id === orderItemId);

      if (!line) {
        throw new Error(`Order item "${orderItemId}" not found`);
      }

      const remainingReturnable = line.quantity - line.returnedQuantity;

      if (totalQty > remainingReturnable) {
        throw new Error(
          `Cannot return ${totalQty} of "${line.title}" (${remainingReturnable} returnable remaining)`,
        );
      }

      returnTotal += line.unitPrice * totalQty;
    }

    if (order.subtotal > 0 && order.discountTotal > 0) {
      const netSubtotal = Math.max(0, order.subtotal - order.discountTotal);
      returnTotal = Math.max(0, Math.round((returnTotal * netSubtotal) / order.subtotal));
    }

    return returnTotal;
  }

  async function reserveAndFulfillReplacementItems(
    order: OrderDTO,
    resolvedNewItems: OrderExchangeAdditionalItemDTO[],
    input: CreateOrderExchangeInput & { orderId: string; actor?: string | null },
    helper: WorkflowRunHelper,
  ): Promise<{
    reservations: Array<{ id: string; locationId: string }>;
    orderedLocations: string[];
  }> {
    const orderedLocations = await resolvePrioritizedLocationIds({
      salesChannelId: order.salesChannelId,
      linkRegistry: deps.linkRegistry,
      stockLocationService: deps.stockLocationService,
    });
    const reservationRequests = await buildAtomicAllocationRequests({
      items: resolvedNewItems.map((item, idx) => ({
        variantId: item.variantId,
        quantity: item.quantity,
        lineItemId: `exch_item_${idx}_${item.variantId}`,
        locationId: item.locationId,
      })),
      orderedLocationIds: orderedLocations,
      linkRegistry: deps.linkRegistry,
      productService: deps.productService,
      explicitLocationId: input.locationId,
      description: `Exchange for Order ${order.id}`,
    });

    const reservations =
      reservationRequests.length > 0 ? await helper.runStep(reserveStep, reservationRequests) : [];

    return { reservations, orderedLocations };
  }

  async function refundExchangeDifferenceIfNeeded(
    orderId: string,
    exchange: OrderExchangeDTO,
    differenceAmount: number,
    autoSettlePayment: boolean | undefined,
    helper: WorkflowRunHelper,
  ): Promise<OrderExchangeDTO> {
    if (differenceAmount >= 0 || !(autoSettlePayment ?? true)) {
      return exchange;
    }

    const refundResult = await helper.runStep(refundDifferenceStep, {
      orderId,
      exchangeId: exchange.id,
      refundAmount: Math.abs(differenceAmount),
    });

    if (refundResult.refundId) {
      return { ...exchange, refundId: refundResult.refundId };
    }

    return exchange;
  }

  function assertExchangeCanProceed(
    order: OrderDTO | null,
    orderId: string,
  ): asserts order is OrderDTO {
    if (!order) {
      throw new Error(`Order "${orderId}" not found`);
    }

    if (order.status === "canceled" || order.status === "archived") {
      throw new Error(`Cannot create exchange for ${order.status} order "${order.id}"`);
    }
  }

  return createWorkflow(
    "createOrderExchange",
    async (
      input: CreateOrderExchangeInput & {
        orderId: string;
        actor?: string | null;
        canRefund?: boolean;
      },
      helper,
    ): Promise<OrderExchangeDTO> => {
      const order = await deps.orderService.retrieve(input.orderId);
      assertExchangeCanProceed(order, input.orderId);

      const returnTotal = calculateValidatedReturnTotal(order, input.returnItems);

      const resolvedNewItems = await resolveAdditionalItems(input.additionalItems, order, deps);
      const replacementTotal = resolvedNewItems.reduce(
        (sum, i) => sum + i.unitPrice * i.quantity,
        0,
      );
      const differenceAmount = replacementTotal - returnTotal;

      if (differenceAmount < 0 && input.autoSettlePayment !== false && input.canRefund === false) {
        throw new ForbiddenError('Missing required permission "orders:refund".');
      }
      const { reservations, orderedLocations } = await reserveAndFulfillReplacementItems(
        order,
        resolvedNewItems,
        input,
        helper,
      );

      const orderReturn = (await helper.runStep(createReturnStep, {
        orderId: order.id,
        items: input.returnItems.map((i) => ({
          orderItemId: i.orderItemId,
          quantity: i.quantity,
        })),
        reason: input.note ?? "Item exchange",
        actor: input.actor,
      })) as OrderReturnDTO;

      let fulfillment: FulfillmentDTO | null = null;

      if (input.autoCreateFulfillment ?? true) {
        const primaryLocationId =
          input.locationId ?? reservations[0]?.locationId ?? orderedLocations[0] ?? null;
        fulfillment = await helper.runStep(fulfillmentStep, {
          order,
          items: resolvedNewItems,
          locationId: primaryLocationId,
          providerId: input.fulfillmentProviderId ?? "flat-rate",
        });
      }

      const settlement = await helper.runStep(settleDifferenceStep, {
        order,
        differenceAmount,
        autoSettlePayment: input.autoSettlePayment ?? true,
        paymentProviderId: input.paymentProviderId,
      });

      const createdExchange = await helper.runStep(persistExchangeStep, {
        orderId: order.id,
        status: fulfillment ? "shipped" : "awaiting_return",
        returnId: orderReturn.id,
        fulfillmentId: fulfillment?.id ?? null,
        returnItems: input.returnItems,
        additionalItems: resolvedNewItems,
        differenceAmount,
        paymentCollectionId: settlement.paymentCollectionId,
        refundId: null,
        note: input.note ?? null,
        reservationIds: reservations.map((r) => r.id),
      });

      const exchange = await refundExchangeDifferenceIfNeeded(
        order.id,
        createdExchange,
        differenceAmount,
        input.autoSettlePayment,
        helper,
      );

      await deps.orderService
        .addEvent(order.id, {
          type: "order.exchange_created",
          actor: input.actor ?? null,
          message: `Exchange ${exchange.id} created (difference: ${differenceAmount})`,
          metadata: {
            exchangeId: exchange.id,
            returnId: orderReturn.id,
            fulfillmentId: fulfillment?.id ?? null,
            differenceAmount,
          },
        })
        .catch((err) => nonCriticalError("workflow:exchange-claim", err));

      await deps.events
        .emit("order.exchange_created", {
          orderId: order.id,
          exchangeId: exchange.id,
          differenceAmount,
        })
        .catch((err) => nonCriticalError("workflow:exchange:emit", err));

      return exchange;
    },
    [
      reserveStep,
      createReturnStep,
      fulfillmentStep,
      settleDifferenceStep,
      persistExchangeStep,
      refundDifferenceStep,
    ],
  );
}
