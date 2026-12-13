import {
  type LinkRegistry,
  type OrderLifecycleRepository,
  orderFulfillmentLink,
  orderPaymentCollectionLink,
} from "@zay/db/internal";
import type {
  CreateOrderClaimInput,
  CreateOrderExchangeInput,
  EventBusLike,
  FulfillmentDTO,
  OrderClaimDTO,
  OrderDTO,
  OrderExchangeAdditionalItemDTO,
  OrderExchangeDTO,
  OrderReturnDTO,
  PaymentCollectionDTO,
} from "@zay/types";
import { logNonCriticalError } from "#kernel/logger";
import type { FulfillmentService } from "../modules/fulfillment/service.js";
import {
  buildAtomicAllocationRequests,
  resolvePrioritizedLocationIds,
} from "../modules/inventory/allocator.js";
import {
  createAllocateAndReserveStep,
  type InventoryService,
} from "../modules/inventory/service.js";
import type { OrderService } from "../modules/order/service.js";
import type { PaymentService } from "../modules/payment/service.js";
import type { PricingService } from "../modules/pricing/service.js";
import type { ProductService } from "../modules/product/service.js";
import type { RegionService } from "../modules/region/service.js";
import type { StockLocationService } from "../modules/stock-location/service.js";
import { createStep, createWorkflow, stepResponse } from "../workflow/engine.js";

export interface ExchangeClaimWorkflowDeps {
  orderService: OrderService;
  orderLifecycleRepo: OrderLifecycleRepository;
  productService: ProductService;
  pricingService: PricingService;
  regionService: RegionService;
  inventoryService: InventoryService;
  stockLocationService: StockLocationService;
  paymentService: PaymentService;
  fulfillmentService: FulfillmentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
}

async function resolveAdditionalItems(
  items: CreateOrderExchangeInput["additionalItems"],
  order: OrderDTO,
  deps: Pick<
    ExchangeClaimWorkflowDeps,
    "productService" | "pricingService" | "regionService" | "linkRegistry"
  >,
): Promise<OrderExchangeAdditionalItemDTO[]> {
  if (items.length === 0) {
    return [];
  }

  const variantIds = Array.from(new Set(items.map((i) => i.variantId)));
  const variants = await deps.productService.findVariantsByIds(variantIds);
  const variantById = new Map(variants.map((v) => [v.id, v]));

  const { map: priceSetMap } = await deps.linkRegistry.findLinkedIds(
    "product_variant",
    "price_set",
    variantIds,
  );
  const priceSetIds = Array.from(
    new Set(
      variantIds.map((id) => priceSetMap.get(id)?.[0]).filter((id): id is string => Boolean(id)),
    ),
  );
  const region = await deps.regionService.retrieve(order.regionId);
  const calculatedPrices =
    priceSetIds.length > 0 && region
      ? await deps.pricingService.calculatePrices(priceSetIds, {
          currencyCode: order.currencyCode,
        })
      : new Map();

  return items.map((req) => {
    const variant = variantById.get(req.variantId);
    const priceSetId = priceSetMap.get(req.variantId)?.[0];
    const resolvedPrice =
      req.unitPrice ??
      (priceSetId ? calculatedPrices.get(priceSetId)?.calculatedAmount : undefined) ??
      0;

    return {
      variantId: req.variantId,
      productId: req.productId ?? variant?.productId ?? null,
      title: req.title ?? variant?.title ?? req.variantId,
      variantTitle: req.variantTitle ?? variant?.title ?? null,
      sku: req.sku ?? variant?.sku ?? null,
      unitPrice: resolvedPrice,
      quantity: req.quantity,
      locationId: req.locationId ?? null,
    };
  });
}

async function resolveRefundTargetPaymentId(
  orderId: string,
  linkRegistry: LinkRegistry,
  paymentService: PaymentService,
  explicitPaymentId?: string,
): Promise<string | null> {
  if (explicitPaymentId) {
    return explicitPaymentId;
  }

  const { map } = await linkRegistry.findLinkedIds("order", "payment_collection", [orderId]);
  const colIds = map.get(orderId) ?? [];

  if (colIds.length === 0) {
    return null;
  }

  const cols = await paymentService.findCollectionsByIds(colIds);
  const captured = cols.flatMap((c) => c.payments).find((p) => p.capturedAmount > p.refundedAmount);

  return captured?.id ?? null;
}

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
      await deps.orderService
        .cancelReturn(comp.orderId, comp.returnId)
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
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
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
      await deps.fulfillmentService
        .cancelFulfillment(comp.fulfillmentId, comp.orderId)
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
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
      let refundId: string | null = null;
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

        await deps.linkRegistry.createLink(
          orderPaymentCollectionLink,
          input.order.id,
          auth.collection.id,
        );
      } else if (input.differenceAmount < 0 && input.autoSettlePayment) {
        const targetPaymentId = await resolveRefundTargetPaymentId(
          input.order.id,
          deps.linkRegistry,
          deps.paymentService,
        );

        if (targetPaymentId) {
          const refundRes = await deps.paymentService.refundPayment(
            targetPaymentId,
            Math.abs(input.differenceAmount),
            "Order exchange price difference refund",
          );
          refundId = refundRes.refund.id;
        }
      }

      return stepResponse(
        {
          paymentCollectionId: paymentCollection?.id ?? null,
          refundId,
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
          .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
        await deps.paymentService
          .cancelCollection(comp.collectionId, comp.providerId, comp.externalTxId)
          .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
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
      await deps.orderLifecycleRepo
        .updateExchange(comp.exchangeId, { status: "canceled" })
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
    },
  );

  return createWorkflow(
    "createOrderExchange",
    async (
      input: CreateOrderExchangeInput & { orderId: string; actor?: string | null },
      helper,
    ): Promise<OrderExchangeDTO> => {
      const order = await deps.orderService.retrieve(input.orderId);

      if (!order) {
        throw new Error(`Order "${input.orderId}" not found`);
      }

      let returnTotal = 0;

      for (const reqRet of input.returnItems) {
        const line = order.items.find((i) => i.id === reqRet.orderItemId);

        if (!line) {
          throw new Error(`Order item "${reqRet.orderItemId}" not found`);
        }

        const remainingReturnable = line.quantity - line.returnedQuantity;

        if (reqRet.quantity > remainingReturnable) {
          throw new Error(
            `Cannot return ${reqRet.quantity} of "${line.title}" (${remainingReturnable} returnable remaining)`,
          );
        }

        returnTotal += line.unitPrice * reqRet.quantity;
      }

      const resolvedNewItems = await resolveAdditionalItems(input.additionalItems, order, deps);
      const replacementTotal = resolvedNewItems.reduce(
        (sum, i) => sum + i.unitPrice * i.quantity,
        0,
      );
      const differenceAmount = replacementTotal - returnTotal;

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
        explicitLocationId: input.locationId,
        description: `Exchange for Order ${order.id}`,
      });

      const reservations =
        reservationRequests.length > 0
          ? await helper.runStep(reserveStep, reservationRequests)
          : [];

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

      const exchange = await helper.runStep(persistExchangeStep, {
        orderId: order.id,
        status: fulfillment ? "shipped" : "awaiting_return",
        returnId: orderReturn.id,
        fulfillmentId: fulfillment?.id ?? null,
        returnItems: input.returnItems,
        additionalItems: resolvedNewItems,
        differenceAmount,
        paymentCollectionId: settlement.paymentCollectionId,
        refundId: settlement.refundId,
        note: input.note ?? null,
        reservationIds: reservations.map((r) => r.id),
      });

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
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));

      await deps.events.emit("order.exchange_created", {
        orderId: order.id,
        exchangeId: exchange.id,
        differenceAmount,
      });

      return exchange;
    },
    [reserveStep, createReturnStep, fulfillmentStep, settleDifferenceStep, persistExchangeStep],
  );
}

/**
 * Saga Workflow (`createOrderClaim`):
 * Handles damage / missing-item / wrong-item claims via refund settlement
 * or zero-cost replacement shipment without restocking damaged inventory.
 */
export function buildCreateOrderClaimWorkflow(deps: ExchangeClaimWorkflowDeps) {
  const reserveStep = createAllocateAndReserveStep(deps.inventoryService);

  const replacementFulfillmentStep = createStep(
    "claim-replacement-fulfillment-step",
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
          orderItemId: `clm_item_${idx}_${i.variantId}`,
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
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
      await deps.fulfillmentService
        .cancelFulfillment(comp.fulfillmentId, comp.orderId)
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
    },
  );

  return createWorkflow(
    "createOrderClaim",
    async (
      input: CreateOrderClaimInput & { orderId: string; actor?: string | null },
      helper,
    ): Promise<OrderClaimDTO> => {
      const order = await deps.orderService.retrieve(input.orderId);

      if (!order) {
        throw new Error(`Order "${input.orderId}" not found`);
      }

      let computedValue = 0;
      const fallbackReplacementInputs: Array<{
        variantId: string;
        productId: string;
        title: string;
        variantTitle: string | null;
        sku: string | null;
        unitPrice: number;
        quantity: number;
      }> = [];

      for (const ci of input.claimItems) {
        const line = order.items.find((i) => i.id === ci.orderItemId);

        if (!line) {
          throw new Error(`Order item "${ci.orderItemId}" not found`);
        }

        if (ci.quantity > line.quantity) {
          throw new Error(
            `Claim quantity ${ci.quantity} exceeds ordered quantity ${line.quantity} for "${line.title}"`,
          );
        }

        computedValue += line.unitPrice * ci.quantity;
        fallbackReplacementInputs.push({
          variantId: line.variantId,
          productId: line.productId,
          title: line.title,
          variantTitle: line.variantTitle,
          sku: line.sku,
          unitPrice: line.unitPrice,
          quantity: ci.quantity,
        });
      }

      let refundAmount = 0;
      let refundId: string | null = null;
      let replacementItems: OrderExchangeAdditionalItemDTO[] = [];
      let fulfillment: FulfillmentDTO | null = null;
      let reservationIds: string[] = [];

      if (input.type === "refund") {
        refundAmount =
          input.refundAmount !== undefined
            ? Math.min(input.refundAmount, order.total)
            : Math.min(computedValue, order.total);

        if (refundAmount > 0) {
          const targetPaymentId = await resolveRefundTargetPaymentId(
            order.id,
            deps.linkRegistry,
            deps.paymentService,
            input.paymentId,
          );

          if (targetPaymentId) {
            const refunded = await deps.paymentService.refundPayment(
              targetPaymentId,
              refundAmount,
              input.note ?? `Order claim (${input.claimItems[0]?.reason ?? "refund"})`,
            );
            refundId = refunded.refund.id;
          }
        }
      } else {
        replacementItems =
          input.additionalItems && input.additionalItems.length > 0
            ? await resolveAdditionalItems(input.additionalItems, order, deps)
            : fallbackReplacementInputs.map((i) => ({ ...i, locationId: null }));

        const orderedLocations = await resolvePrioritizedLocationIds({
          salesChannelId: order.salesChannelId,
          linkRegistry: deps.linkRegistry,
          stockLocationService: deps.stockLocationService,
        });
        const reservationRequests = await buildAtomicAllocationRequests({
          items: replacementItems.map((item, idx) => ({
            variantId: item.variantId,
            quantity: item.quantity,
            lineItemId: `clm_item_${idx}_${item.variantId}`,
            locationId: item.locationId,
          })),
          orderedLocationIds: orderedLocations,
          linkRegistry: deps.linkRegistry,
          explicitLocationId: input.locationId,
          description: `Claim replacement for Order ${order.id}`,
        });

        const reservations =
          reservationRequests.length > 0
            ? await helper.runStep(reserveStep, reservationRequests)
            : [];
        reservationIds = reservations.map((r) => r.id);

        if (input.autoFulfillReplacement ?? true) {
          fulfillment = await helper.runStep(replacementFulfillmentStep, {
            order,
            items: replacementItems,
            locationId:
              input.locationId ?? reservations[0]?.locationId ?? orderedLocations[0] ?? null,
            providerId: input.fulfillmentProviderId ?? "flat-rate",
          });
        }
      }

      const status =
        (input.type === "refund" && refundId !== null) ||
        (input.type === "replace" && fulfillment !== null)
          ? "resolved"
          : "open";

      const claim = await deps.orderLifecycleRepo.createClaim({
        orderId: order.id,
        type: input.type,
        status,
        claimItems: input.claimItems.map((ci) => ({
          orderItemId: ci.orderItemId,
          quantity: ci.quantity,
          reason: ci.reason,
          note: ci.note ?? null,
          images: ci.images ?? [],
        })),
        additionalItems: replacementItems,
        refundAmount,
        refundId,
        fulfillmentId: fulfillment?.id ?? null,
        note: input.note ?? null,
        metadata: { reservationIds },
      });

      await deps.orderService
        .addEvent(order.id, {
          type: "order.claim_created",
          actor: input.actor ?? null,
          message: `Claim ${claim.id} (${input.type}) created`,
          metadata: {
            claimId: claim.id,
            type: input.type,
            refundAmount,
            fulfillmentId: fulfillment?.id ?? null,
          },
        })
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));

      await deps.events.emit("order.claim_created", {
        orderId: order.id,
        claimId: claim.id,
        type: input.type,
        refundAmount,
      });

      return claim;
    },
    [reserveStep, replacementFulfillmentStep],
  );
}
