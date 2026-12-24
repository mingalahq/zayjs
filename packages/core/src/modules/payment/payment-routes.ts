import type { LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type { EventBusLike, ProviderRegistryLike } from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { logNonCriticalError, zayLogger } from "#kernel/logger";
import { assertStoreCartAccess } from "#modules/cart/cart-routes";
import type { CartService } from "#modules/cart/cart-service";
import type { InventoryService } from "#modules/inventory/inventory-service";
import type { OrderService } from "#modules/order/order-service";
import type { RegionService } from "#modules/region/region-service";
import type { ZayHonoEnv } from "#rbac/middleware";
import { initiatePaymentSessionSchema } from "./payment-schemas.js";
import type { PaymentService } from "./payment-service.js";

export interface PaymentStoreRouterDeps {
  providers: ProviderRegistryLike;
  cartService: CartService;
  paymentService: PaymentService;
  orderService: OrderService;
  inventoryService: InventoryService;
  regionService?: RegionService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
}

/**
 * Mounts storefront payment endpoints:
 * - `GET /payment-providers`
 * - `POST /carts/:id/payment-sessions`
 * - `POST /webhooks/payments/:providerId`
 */
export function createPaymentStoreRouter(deps: PaymentStoreRouterDeps): Hono<ZayHonoEnv> {
  const {
    providers,
    cartService,
    paymentService,
    orderService,
    inventoryService,
    linkRegistry,
    events,
  } = deps;
  const router = new Hono<ZayHonoEnv>();

  router.get("/payment-providers", (c) => {
    const items = providers.listWithDefaults("payment").map(({ id, isDefault }) => {
      const provider = providers.get("payment", id);
      return {
        id,
        displayName:
          provider.displayName ?? (id === "manual" ? "Manual Payment (Pay on Delivery)" : id),
        isDefault,
      };
    });

    return respond.ok(c, { payment_providers: items, count: items.length });
  });

  router.post("/carts/:id/payment-sessions", async (c) => {
    const cartId = c.req.param("id");
    const cart = await cartService.retrieve(cartId);

    if (!cart) {
      throw new ZayHttpError(404, "CART_NOT_FOUND", `Cart "${cartId}" not found`);
    }

    assertStoreCartAccess(c, cart);

    if (cart.completedAt) {
      throw new ZayHttpError(400, "CART_COMPLETED", "Cart is already completed");
    }

    const body = await parseJsonBody(c, initiatePaymentSessionSchema, { allowEmpty: true });
    const provider = providers.get("payment", body.providerId);

    if (deps.regionService) {
      const region = await deps.regionService.retrieve(cart.regionId);

      if (
        region &&
        region.paymentProviderIds.length > 0 &&
        !region.paymentProviderIds.includes(provider.id)
      ) {
        throw new ZayHttpError(
          400,
          "PAYMENT_PROVIDER_NOT_ALLOWED",
          `Payment provider "${provider.id}" is not enabled for this region`,
        );
      }
    }

    if (provider.initiateSession) {
      const session = await provider.initiateSession({
        cartId: cart.id,
        amount: cart.total,
        currencyCode: cart.currencyCode,
        email: cart.email,
        metadata: body.metadata,
      });

      return respond.created(c, { payment_session: session });
    }

    return respond.created(c, {
      payment_session: {
        sessionId: `ps_${cart.id}`,
        providerId: provider.id,
        status: "pending",
        data: {},
      },
    });
  });

  router.post("/webhooks/payments/:providerId", async (c) => {
    const providerId = c.req.param("providerId");
    const rawBody = await c.req.text();
    const headers: Record<string, string | undefined> = {};
    c.req.raw.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    const result = await paymentService.reconcileWebhookEvent(providerId, rawBody, headers);

    if (result.handled && result.applied && result.paymentCollectionId && result.collection) {
      const { map } = await linkRegistry.findLinkedIds("payment_collection", "order", [
        result.paymentCollectionId,
      ]);
      const orderIds = map.get(result.paymentCollectionId) ?? [];
      const linkedOrders = orderIds.length > 0 ? await orderService.findByIds(orderIds) : [];
      const orderById = new Map(linkedOrders.map((o) => [o.id, o]));

      for (const orderId of orderIds) {
        const order = orderById.get(orderId);

        if (!order) {
          continue;
        }

        if (result.event === "failed" || result.event === "canceled") {
          const isCollectionNonPaid =
            result.collection.status !== "captured" &&
            result.collection.status !== "partially_captured" &&
            result.collection.status !== "refunded" &&
            result.collection.status !== "partially_refunded";
          const canCancelOrder =
            order.status !== "canceled" &&
            order.status !== "completed" &&
            order.paymentStatus !== "captured" &&
            order.paymentStatus !== "partially_captured" &&
            order.paymentStatus !== "refunded" &&
            order.paymentStatus !== "partially_refunded" &&
            order.fulfillmentStatus !== "shipped" &&
            order.fulfillmentStatus !== "delivered" &&
            order.fulfillmentStatus !== "fulfilled";

          if (isCollectionNonPaid && canCancelOrder) {
            await orderService.updateStatuses(orderId, {
              status: "canceled",
              paymentStatus: result.collection.status,
            });
            await orderService
              .addEvent(orderId, {
                type: "order.payment_failed",
                message: `Payment ${result.event} via ${providerId} webhook`,
                metadata: { paymentId: result.paymentId },
              })
              .catch((err) => logNonCriticalError("payment:routes", err));

            const resIds = Array.isArray(order.metadata?.reservationIds)
              ? (order.metadata.reservationIds as string[])
              : [];

            for (const resId of resIds) {
              await inventoryService.deleteReservation(resId).catch((err) => {
                zayLogger.error(
                  `[zay:payment] Failed to release reservation "${resId}" after webhook ${result.event}:`,
                  err instanceof Error ? err.message : String(err),
                );
              });
            }

            await events.emit("order.payment_failed", {
              orderId,
              paymentId: result.paymentId,
              reason: `webhook:${result.event}`,
            });
          }
        } else {
          await orderService.updateStatuses(orderId, {
            paymentStatus: result.collection.status,
          });

          if (result.event === "captured") {
            await orderService
              .addEvent(orderId, {
                type: "payment.captured",
                message: `Payment captured via ${providerId} webhook`,
                metadata: { paymentId: result.paymentId },
              })
              .catch((err) => logNonCriticalError("payment:routes", err));
          }
        }
      }
    }

    if (!result.handled && result.reason) {
      zayLogger.warn("[zay:payment] Payment webhook not handled", {
        providerId,
        reason: result.reason,
      });
    }

    return respond.ok(c, {
      received: true,
      handled: result.handled,
    });
  });

  return router;
}
