import { cartPaymentCollectionLink, orderPaymentCollectionLink } from "@zay/db/internal";
import type { CartDTO, OrderDTO, PaymentCollectionDTO, PaymentRecordDTO } from "@zay/types";
import { formatOrderNumber } from "@zay/utils";
import { nonCriticalError, zayLogger } from "#kernel/logger";
import {
  buildAtomicAllocationRequests,
  resolvePrioritizedLocationIds,
} from "#modules/inventory/allocator";
import { createAllocateAndReserveStep } from "#modules/inventory/inventory-service";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";
import type { CompleteCartInput, CompleteCartResult, CompleteCartWorkflowDeps } from "./types.js";

/**
 * Order-First Checkout Saga Workflow (`completeCart`):
 * 1. Validate cart has items and isn't already completed
 * 2. Atomically reserve inventory for every linked inventory item (compensate: release reservations LIFO)
 * 3. Create pending Order snapshot FIRST & lock cart (compensate: cancel order & unlock cart — audit-preserving)
 * 4. Authorize payment via PaymentProvider with `referenceId: order.id`, link PaymentCollection, update order status (compensate: cancel payment & dismiss links)
 * 5. Increment promotion usage, emit `orderCreated` hook & `order.placed` domain event, send confirmation email
 */
export function buildCompleteCartWorkflow(deps: CompleteCartWorkflowDeps) {
  const claimCartStep = createStep(
    "validate-cart-step",
    async (input: { cartId: string; paymentProviderId?: string }) => {
      const existing = await deps.cartService.retrieve(input.cartId);

      if (!existing) {
        throw new Error(`Cart "${input.cartId}" not found`);
      }

      if (existing.completedAt) {
        throw new Error(`Cart "${input.cartId}" is already completed`);
      }

      if (existing.items.length === 0) {
        throw new Error("Cannot complete an empty cart");
      }

      if (deps.regionService) {
        const region = await deps.regionService.retrieve(existing.regionId);
        const resolvedProvider = deps.providers.get("payment", input.paymentProviderId);

        if (
          region &&
          region.paymentProviderIds.length > 0 &&
          !region.paymentProviderIds.includes(resolvedProvider.id)
        ) {
          throw new Error(
            `Payment provider "${resolvedProvider.id}" is not enabled for this region`,
          );
        }
      }

      const claimed = await deps.cartService.claimForCompletion(input.cartId);

      if (!claimed) {
        throw new Error(`Cart "${input.cartId}" is already completed`);
      }

      try {
        const repriced = await deps.cartService.refreshPricesForCheckout(input.cartId);
        return stepResponse(repriced, { cartId: repriced.id });
      } catch (err) {
        await deps.cartService.markCompleted(input.cartId, null).catch((error) => {
          zayLogger.error("[Workflow] Failed to unclaim cart after checkout repricing failure", {
            cartId: input.cartId,
            error,
          });
        });
        throw err;
      }
    },
    async (comp) => {
      await deps.cartService.markCompleted(comp.cartId, null);
    },
  );

  async function reserveCampaignBudgetForPromo(
    promo: { id: string; campaignId?: string | null },
    discountByPromotionId: Map<string, number>,
  ): Promise<{ campaignId: string; delta: number } | null> {
    if (!promo.campaignId) {
      return null;
    }

    const campaign = await deps.promotionService.retrieveCampaign(promo.campaignId);

    if (!campaign) {
      return null;
    }

    const delta = campaign.budgetType === "spend" ? (discountByPromotionId.get(promo.id) ?? 0) : 1;

    if (delta <= 0) {
      return null;
    }

    const budgetOk = await deps.promotionService.reserveCampaignBudget(campaign.id, delta);

    if (!budgetOk) {
      throw new Error(`Campaign "${campaign.name}" has reached its budget limit`);
    }

    return { campaignId: campaign.id, delta };
  }

  async function releasePromotionReservationsBestEffort(
    campaignDeltas: Array<{ campaignId: string; delta: number }>,
    promoIds: string[],
  ): Promise<void> {
    for (const entry of [...campaignDeltas].reverse()) {
      await deps.promotionService
        .releaseCampaignBudget(entry.campaignId, entry.delta)
        .catch((compErr) => nonCriticalError("workflow:complete-cart", compErr));
    }

    for (const id of [...promoIds].reverse()) {
      await deps.promotionService
        .decrementUsage(id)
        .catch((compErr) => nonCriticalError("workflow:complete-cart", compErr));
    }
  }

  const reservePromotionsStep = createStep(
    "reserve-promotions-step",
    async (cart: CartDTO) => {
      const uniqueProductIds = Array.from(new Set(cart.items.map((i) => i.productId)));
      const [customer, categoriesByProductId] = await Promise.all([
        cart.customerId && deps.customerService
          ? deps.customerService.retrieve(cart.customerId)
          : Promise.resolve(null),
        uniqueProductIds.length > 0 && deps.productService?.findCategoryIdsByProductIds
          ? deps.productService.findCategoryIdsByProductIds(uniqueProductIds)
          : Promise.resolve(new Map<string, string[]>()),
      ]);
      const customerGroupIds = (customer?.groups ?? []).map((g) => g.id);
      const allCategoryIds = Array.from(
        new Set(cart.items.flatMap((i) => categoriesByProductId.get(i.productId) ?? [])),
      );

      const { appliedPromotions, discountByPromotionId } =
        await deps.promotionService.calculateDiscount(
          cart.promoCodes,
          cart.subtotal,
          cart.currencyCode,
          new Date(),
          {
            regionId: cart.regionId,
            salesChannelId: cart.salesChannelId,
            customerId: cart.customerId,
            customerGroupIds,
            productIds: cart.items.map((item) => item.productId),
            categoryIds: allCategoryIds,
            items: cart.items.map((item) => ({
              productId: item.productId,
              categoryIds: categoriesByProductId.get(item.productId) ?? [],
              lineTotal: item.unitPrice * item.quantity,
            })),
          },
        );

      const reservedPromoIds: string[] = [];
      const reservedCampaignDeltas: Array<{ campaignId: string; delta: number }> = [];

      try {
        for (const promo of appliedPromotions) {
          const ok = await deps.promotionService.incrementUsage(promo.id);

          if (!ok) {
            throw new Error(`Promotion "${promo.code}" has reached its usage limit`);
          }

          reservedPromoIds.push(promo.id);

          const reservedCampaign = await reserveCampaignBudgetForPromo(
            promo,
            discountByPromotionId,
          );

          if (reservedCampaign) {
            reservedCampaignDeltas.push(reservedCampaign);
          }
        }
      } catch (err) {
        await releasePromotionReservationsBestEffort(reservedCampaignDeltas, reservedPromoIds);
        throw err;
      }

      return stepResponse(reservedPromoIds, {
        promoIds: reservedPromoIds,
        campaignDeltas: reservedCampaignDeltas,
      });
    },
    async (comp) => {
      const errors: unknown[] = [];

      for (const entry of [...comp.campaignDeltas].reverse()) {
        try {
          await deps.promotionService.releaseCampaignBudget(entry.campaignId, entry.delta);
        } catch (err) {
          errors.push(err);
        }
      }

      for (const id of [...comp.promoIds].reverse()) {
        try {
          await deps.promotionService.decrementUsage(id);
        } catch (err) {
          errors.push(err);
        }
      }

      if (errors.length > 0) {
        throw new AggregateError(
          errors,
          "Failed to release promotion reservations during rollback",
        );
      }
    },
  );

  const reserveInventoryStep = createAllocateAndReserveStep(deps.inventoryService);

  const createPendingOrderStep = createStep(
    "create-pending-order-step",
    async (input: {
      cart: CartDTO;
      reservationIds: string[];
      reservationLineBindings: Array<{ reservationId: string; cartLineItemId: string | null }>;
    }) => {
      const order = await deps.orderService.create({
        regionId: input.cart.regionId,
        salesChannelId: input.cart.salesChannelId,
        customerId: input.cart.customerId,
        email: input.cart.email,
        currencyCode: input.cart.currencyCode,
        subtotal: input.cart.subtotal,
        discountTotal: input.cart.discountTotal,
        shippingTotal: input.cart.shippingTotal,
        taxTotal: input.cart.taxTotal,
        total: input.cart.total,
        shippingAddress: input.cart.shippingAddress,
        billingAddress: input.cart.billingAddress,
        paymentStatus: input.cart.total === 0 ? "captured" : "not_paid",
        items: input.cart.items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          title: item.title,
          variantTitle: item.variantTitle,
          sku: item.sku,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          subtotal: item.subtotal,
        })),
        metadata: {
          cartId: input.cart.id,
          promoCodes: input.cart.promoCodes,
          reservationIds: input.reservationIds,
        },
      });

      // Rebind reservations from cart_line_item.id -> order_item.id so shipment commit
      // and order cancellation target the exact reservations for this order.
      const cartLineToOrderItem = new Map<string, string>();
      for (let i = 0; i < input.cart.items.length; i += 1) {
        const cartItem = input.cart.items[i];
        const orderItem = order.items[i];
        if (cartItem && orderItem) {
          cartLineToOrderItem.set(cartItem.id, orderItem.id);
        }
      }

      for (const binding of input.reservationLineBindings) {
        const orderItemId = binding.cartLineItemId
          ? cartLineToOrderItem.get(binding.cartLineItemId)
          : undefined;

        if (orderItemId) {
          await deps.inventoryService.rebindReservationLineItem(binding.reservationId, orderItemId);
        }
      }

      return stepResponse(order, {
        orderId: order.id,
        cartId: input.cart.id,
      });
    },
    async (comp) => {
      await deps.orderService.updateStatuses(comp.orderId, {
        status: "canceled",
        paymentStatus: "canceled",
      });
      await deps.orderService
        .addEvent(comp.orderId, {
          type: "order.payment_failed",
          message: "Order canceled after checkout rollback",
        })
        .catch((err) => nonCriticalError("workflow:complete-cart", err));
    },
  );

  const authorizePaymentStep = createStep(
    "authorize-payment-step",
    async (input: { cart: CartDTO; order: OrderDTO; paymentProviderId?: string }) => {
      const { collection, payment } = await deps.paymentService.authorizeCollection({
        amount: input.cart.total,
        currencyCode: input.cart.currencyCode,
        referenceId: input.order.id,
        providerId: input.paymentProviderId,
      });

      let cartLinked = false;
      let orderLinked = false;

      try {
        await deps.linkRegistry.createLink(cartPaymentCollectionLink, input.cart.id, collection.id);
        cartLinked = true;

        await deps.linkRegistry.createLink(
          orderPaymentCollectionLink,
          input.order.id,
          collection.id,
        );
        orderLinked = true;

        const updatedOrder =
          (await deps.orderService.updateStatuses(input.order.id, {
            paymentStatus: collection.status,
          })) ?? input.order;

        return stepResponse(
          { collection, payment, order: updatedOrder },
          {
            orderId: input.order.id,
            cartId: input.cart.id,
            collectionId: collection.id,
            providerId: payment.providerId,
            externalTransactionId: payment.externalTransactionId,
          },
        );
      } catch (err) {
        if (orderLinked) {
          await deps.linkRegistry
            .dismissLink(orderPaymentCollectionLink, input.order.id, collection.id)
            .catch((cleanupErr) => nonCriticalError("workflow:complete-cart", cleanupErr));
        }

        if (cartLinked) {
          await deps.linkRegistry
            .dismissLink(cartPaymentCollectionLink, input.cart.id, collection.id)
            .catch((cleanupErr) => nonCriticalError("workflow:complete-cart", cleanupErr));
        }

        await deps.paymentService
          .voidOrRefundCollection(collection.id, payment.providerId, payment.externalTransactionId)
          .catch((cleanupErr) => nonCriticalError("workflow:complete-cart", cleanupErr));

        throw err;
      }
    },
    async (comp) => {
      await deps.linkRegistry
        .dismissLink(orderPaymentCollectionLink, comp.orderId, comp.collectionId)
        .catch((err) => nonCriticalError("workflow:complete-cart", err));
      await deps.linkRegistry
        .dismissLink(cartPaymentCollectionLink, comp.cartId, comp.collectionId)
        .catch((err) => nonCriticalError("workflow:complete-cart", err));
      const rolledBackStatus = await deps.paymentService.voidOrRefundCollection(
        comp.collectionId,
        comp.providerId,
        comp.externalTransactionId,
      );
      await deps.orderService.updateStatuses(comp.orderId, {
        paymentStatus: rolledBackStatus,
      });
    },
  );

  return createWorkflow(
    "completeCart",
    async (input: CompleteCartInput, helper): Promise<CompleteCartResult> => {
      const cart = await helper.runStep(claimCartStep, {
        cartId: input.cartId,
        paymentProviderId: input.paymentProviderId,
      });

      // Allocate inventory reservations using SalesChannel <-> StockLocation priority & stock availability
      const orderedLocationIds = await resolvePrioritizedLocationIds({
        salesChannelId: cart.salesChannelId,
        linkRegistry: deps.linkRegistry,
        stockLocationService: deps.stockLocationService,
      });

      const reservationInputs = await buildAtomicAllocationRequests({
        items: cart.items.map((item) => ({
          variantId: item.variantId,
          quantity: item.quantity,
          lineItemId: item.id,
        })),
        orderedLocationIds,
        linkRegistry: deps.linkRegistry,
        productService: deps.productService,
        description: `Cart ${cart.id}`,
      });

      const reservations =
        reservationInputs.length > 0
          ? await helper.runStep(reserveInventoryStep, reservationInputs)
          : [];
      const reservationIds = reservations.map((r) => r.id);
      const reservationLineBindings = reservations.map((r) => ({
        reservationId: r.id,
        cartLineItemId: r.lineItemId,
      }));

      if (cart.promoCodes.length > 0) {
        await helper.runStep(reservePromotionsStep, cart);
      }

      const pendingOrder = await helper.runStep(createPendingOrderStep, {
        cart,
        reservationIds,
        reservationLineBindings,
      });

      const authResult: {
        collection: PaymentCollectionDTO;
        payment?: PaymentRecordDTO;
        order: OrderDTO;
      } =
        cart.total === 0
          ? {
              collection: {
                id: `pcol_free_${pendingOrder.id}`,
                currencyCode: cart.currencyCode,
                amount: 0,
                authorizedAmount: 0,
                capturedAmount: 0,
                refundedAmount: 0,
                status: "captured" as const,
                payments: [],
                createdAt: pendingOrder.createdAt,
                updatedAt: pendingOrder.updatedAt,
              },
              payment: undefined,
              order: pendingOrder,
            }
          : ((await helper.runStep(authorizePaymentStep, {
              cart,
              order: pendingOrder,
              paymentProviderId: input.paymentProviderId,
            })) as {
              collection: PaymentCollectionDTO;
              payment: PaymentRecordDTO;
              order: OrderDTO;
            });

      await helper.emitHook("orderCreated", {
        order: authResult.order,
        paymentCollection: authResult.collection,
      });
      await deps.events
        .emit("order.placed", {
          orderId: authResult.order.id,
          total: authResult.order.total,
          currencyCode: authResult.order.currencyCode,
        })
        .catch((err) => nonCriticalError("workflow:complete-cart:emit", err));

      if (authResult.order.email) {
        const notifier = deps.providers.getNotificationByChannel("email");
        await notifier
          .send({
            channel: "email",
            to: authResult.order.email,
            template: "order.placed",
            subject: `Order ${formatOrderNumber(authResult.order.displayId)} confirmed`,
            data: {
              orderId: authResult.order.id,
              total: authResult.order.total,
              currencyCode: authResult.order.currencyCode,
            },
          })
          .catch((err) => nonCriticalError("workflow:complete-cart", err));
      }

      return {
        order: authResult.order,
        paymentCollection: authResult.collection,
        reservationIds,
      };
    },
    [
      claimCartStep,
      reserveInventoryStep,
      reservePromotionsStep,
      createPendingOrderStep,
      authorizePaymentStep,
    ],
  );
}
