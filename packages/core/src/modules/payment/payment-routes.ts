import type { LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type { EventBusLike, ProviderRegistryLike } from "@zay/types";
import { Hono } from "hono";
import { BadRequestError, NotFoundError, parseJsonBody } from "#http/utils";
import { nonCriticalError, zayLogger } from "#kernel/logger";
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
      throw new NotFoundError(`Cart "${cartId}" not found`, { code: "CART_NOT_FOUND" });
    }

    assertStoreCartAccess(c, cart);

    if (cart.completedAt) {
      throw new BadRequestError("Cart is already completed", { code: "CART_COMPLETED" });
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
        throw new BadRequestError(
          `Payment provider "${provider.id}" is not enabled for this region`,
          { code: "PAYMENT_PROVIDER_NOT_ALLOWED" },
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

  const PAID_STATUSES = new Set([
    "captured",
    "partially_captured",
    "refunded",
    "partially_refunded",
  ]);
  const SHIPPED_STATUSES = new Set(["shipped", "delivered", "fulfilled"]);

  async function reconcileFailedWebhookOrder(
    orderId: string,
    order: {
      status: string;
      paymentStatus: string;
      fulfillmentStatus: string;
      metadata?: Record<string, unknown> | null;
    },
    providerId: string,
    result: Awaited<ReturnType<PaymentService["reconcileWebhookEvent"]>>,
  ): Promise<void> {
    if (
      !result.collection ||
      PAID_STATUSES.has(result.collection.status) ||
      order.status === "canceled" ||
      order.status === "completed" ||
      PAID_STATUSES.has(order.paymentStatus) ||
      SHIPPED_STATUSES.has(order.fulfillmentStatus)
    ) {
      return;
    }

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
      .catch((err) => nonCriticalError("payment:routes", err));

    const resIds = Array.isArray(order.metadata?.reservationIds)
      ? order.metadata.reservationIds.filter((id): id is string => typeof id === "string")
      : [];

    for (const resId of resIds) {
      await inventoryService.deleteReservation(resId).catch((error) => {
        zayLogger.error("[Payment] Failed to release inventory reservation after webhook", {
          reservationId: resId,
          orderId,
          webhookEvent: result.event,
          error,
        });
      });
    }

    await events.emit("order.payment_failed", {
      orderId,
      paymentId: result.paymentId,
      reason: `webhook:${result.event}`,
    });
  }

  async function reconcileSingleWebhookOrder(
    orderId: string,
    order: NonNullable<Awaited<ReturnType<OrderService["findByIds"]>>[number]>,
    providerId: string,
    result: Awaited<ReturnType<PaymentService["reconcileWebhookEvent"]>>,
    collectionStatus: NonNullable<
      Awaited<ReturnType<PaymentService["reconcileWebhookEvent"]>>["collection"]
    >["status"],
  ): Promise<void> {
    if (!result.applied) {
      if (result.duplicate && order.paymentStatus !== collectionStatus) {
        await orderService.updateStatuses(orderId, { paymentStatus: collectionStatus });
      }
      return;
    }

    if (result.event === "failed" || result.event === "canceled") {
      await reconcileFailedWebhookOrder(orderId, order, providerId, result);
      return;
    }

    await orderService.updateStatuses(orderId, { paymentStatus: collectionStatus });

    if (result.event === "captured") {
      await orderService
        .addEvent(orderId, {
          type: "payment.captured",
          message: `Payment captured via ${providerId} webhook`,
          metadata: { paymentId: result.paymentId },
        })
        .catch((err) => nonCriticalError("payment:routes", err));
    }
  }

  async function reconcileWebhookLinkedOrders(
    providerId: string,
    result: Awaited<ReturnType<PaymentService["reconcileWebhookEvent"]>>,
  ): Promise<void> {
    if (!result.handled || !result.paymentCollectionId || !result.collection) {
      return;
    }

    const { map } = await linkRegistry.findLinkedIds("payment_collection", "order", [
      result.paymentCollectionId,
    ]);
    const orderIds = map.get(result.paymentCollectionId) ?? [];
    const linkedOrders = orderIds.length > 0 ? await orderService.findByIds(orderIds) : [];
    const orderById = new Map(linkedOrders.map((o) => [o.id, o]));

    for (const orderId of orderIds) {
      const order = orderById.get(orderId);

      if (order) {
        await reconcileSingleWebhookOrder(
          orderId,
          order,
          providerId,
          result,
          result.collection.status,
        );
      }
    }
  }

  router.post("/webhooks/payments/:providerId", async (c) => {
    const providerId = c.req.param("providerId");
    const rawBody = await c.req.text();
    const headers: Record<string, string | undefined> = {};
    c.req.raw.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    const result = await paymentService.reconcileWebhookEvent(
      providerId,
      rawBody,
      headers,
      (appliedResult) => reconcileWebhookLinkedOrders(providerId, appliedResult),
    );

    if (result.duplicate) {
      await reconcileWebhookLinkedOrders(providerId, result);
    }

    if (!result.handled && result.reason) {
      zayLogger.warn("[Payment] Payment webhook skipped", {
        providerId,
        reason: result.reason,
      });

      if (result.reason.startsWith("No payment matched")) {
        return respond.error(c, {
          status: 404,
          code: "PAYMENT_NOT_FOUND",
          message: "Payment record not found yet; retry webhook delivery.",
        });
      }
    }

    return respond.ok(c, {
      received: true,
      handled: result.handled,
    });
  });

  return router;
}
