import { cartPaymentCollectionLink, orderPaymentCollectionLink } from "@zay/db/internal";
import type { CartDTO, OrderDTO, PaymentCollectionDTO, PaymentRecordDTO } from "@zay/types";
import { formatOrderNumber } from "@zay/utils";
import { logNonCriticalError } from "#kernel/logger";
import {
  buildAtomicAllocationRequests,
  resolvePrioritizedLocationIds,
} from "#modules/inventory/allocator";
import { createAllocateAndReserveStep } from "#modules/inventory/service";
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
    async (cartId: string) => {
      const existing = await deps.cartService.retrieve(cartId);

      if (!existing) {
        throw new Error(`Cart "${cartId}" not found`);
      }

      if (existing.completedAt) {
        throw new Error(`Cart "${cartId}" is already completed`);
      }

      if (existing.items.length === 0) {
        throw new Error("Cannot complete an empty cart");
      }

      const claimed = await deps.cartService.claimForCompletion(cartId);

      if (!claimed) {
        throw new Error(`Cart "${cartId}" is already completed`);
      }

      return stepResponse(claimed, { cartId: claimed.id });
    },
    async (comp) => {
      await deps.cartService.markCompleted(comp.cartId, null);
    },
  );

  const reservePromotionsStep = createStep(
    "reserve-promotions-step",
    async (promoCodes: string[]) => {
      const reservedIds: string[] = [];

      try {
        for (const code of promoCodes) {
          const promo = await deps.promotionService.findByCode(code);

          if (!promo) {
            continue;
          }

          const ok = await deps.promotionService.incrementUsage(promo.id);

          if (!ok) {
            throw new Error(`Promotion "${promo.code}" has reached its usage limit`);
          }

          reservedIds.push(promo.id);
        }
      } catch (err) {
        for (const id of reservedIds.reverse()) {
          await deps.promotionService
            .decrementUsage(id)
            .catch((compErr) => logNonCriticalError("workflow:complete-cart", compErr));
        }

        throw err;
      }

      return stepResponse(reservedIds, { promoIds: reservedIds });
    },
    async (comp) => {
      for (const id of [...comp.promoIds].reverse()) {
        await deps.promotionService
          .decrementUsage(id)
          .catch((err) => logNonCriticalError("workflow:complete-cart", err));
      }
    },
  );

  const reserveInventoryStep = createAllocateAndReserveStep(deps.inventoryService);

  const createPendingOrderStep = createStep(
    "create-pending-order-step",
    async (input: { cart: CartDTO; reservationIds: string[] }) => {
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
        paymentStatus: "not_paid",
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
        .catch((err) => logNonCriticalError("workflow:complete-cart", err));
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
            .catch((cleanupErr) => logNonCriticalError("workflow:complete-cart", cleanupErr));
        }

        if (cartLinked) {
          await deps.linkRegistry
            .dismissLink(cartPaymentCollectionLink, input.cart.id, collection.id)
            .catch((cleanupErr) => logNonCriticalError("workflow:complete-cart", cleanupErr));
        }

        await deps.paymentService
          .cancelCollection(collection.id, payment.providerId, payment.externalTransactionId)
          .catch((cleanupErr) => logNonCriticalError("workflow:complete-cart", cleanupErr));

        throw err;
      }
    },
    async (comp) => {
      await deps.linkRegistry
        .dismissLink(orderPaymentCollectionLink, comp.orderId, comp.collectionId)
        .catch((err) => logNonCriticalError("workflow:complete-cart", err));
      await deps.linkRegistry
        .dismissLink(cartPaymentCollectionLink, comp.cartId, comp.collectionId)
        .catch((err) => logNonCriticalError("workflow:complete-cart", err));
      await deps.paymentService.cancelCollection(
        comp.collectionId,
        comp.providerId,
        comp.externalTransactionId,
      );
      await deps.orderService.updateStatuses(comp.orderId, {
        paymentStatus: "canceled",
      });
    },
  );

  return createWorkflow(
    "completeCart",
    async (input: CompleteCartInput, helper): Promise<CompleteCartResult> => {
      const cart = await helper.runStep(claimCartStep, input.cartId);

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
        description: `Cart ${cart.id}`,
      });

      const reservations =
        reservationInputs.length > 0
          ? await helper.runStep(reserveInventoryStep, reservationInputs)
          : [];
      const reservationIds = reservations.map((r) => r.id);

      if (cart.promoCodes.length > 0) {
        await helper.runStep(reservePromotionsStep, cart.promoCodes);
      }

      const pendingOrder = await helper.runStep(createPendingOrderStep, {
        cart,
        reservationIds,
      });

      const authResult = (await helper.runStep(authorizePaymentStep, {
        cart,
        order: pendingOrder,
        paymentProviderId: input.paymentProviderId,
      })) as {
        collection: PaymentCollectionDTO;
        payment: PaymentRecordDTO;
        order: OrderDTO;
      };

      await helper.emitHook("orderCreated", {
        order: authResult.order,
        paymentCollection: authResult.collection,
      });
      await deps.events.emit("order.placed", {
        orderId: authResult.order.id,
        total: authResult.order.total,
        currencyCode: authResult.order.currencyCode,
      });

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
          .catch((err) => logNonCriticalError("workflow:complete-cart", err));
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
