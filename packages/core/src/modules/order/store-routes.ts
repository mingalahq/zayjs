import type { LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import { Hono } from "hono";
import { parsePagination, ZayHttpError } from "#http/utils";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import type { PaymentService } from "#modules/payment/payment-service";
import type { ZayHonoEnv } from "#rbac/middleware";
import { hydrateOrder, hydrateOrders } from "./admin-routes.js";
import { verifyGuestOrderToken } from "./order-token.js";
import type { OrderService } from "./order-service.js";

export interface OrderStoreRouteDeps {
  orderService: OrderService;
  paymentService: PaymentService;
  fulfillmentService: FulfillmentService;
  linkRegistry: LinkRegistry;
  /** Secret used to verify signed guest order confirmation tokens on `GET /store/orders/:id`. */
  orderTokenSecret?: string;
}

export function createOrderStoreRouter(deps: OrderStoreRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const authUser = c.get("authUser");

    if (!authUser) {
      throw new ZayHttpError(
        401,
        "UNAUTHORIZED",
        "Customer authentication required to list orders",
      );
    }

    const pagination = parsePagination(c);
    const scopedChannelIds = c.get("scopedSalesChannelIds");

    // Unverified accounts can view orders placed under their own `customerId`,
    // while only verified emails can also claim historical guest orders by email.
    const ownerFilter =
      authUser.emailVerified === false
        ? { customerId: authUser.id }
        : { customerOrEmail: { customerId: authUser.id, email: authUser.email } };

    const page = await deps.orderService.listPaginated({
      ...ownerFilter,
      ...(scopedChannelIds ? { salesChannelIds: scopedChannelIds } : {}),
      limit: pagination.limit,
      offset: pagination.offset,
    });
    const hydrated = await hydrateOrders(page.orders, deps);

    return respond.ok(c, {
      orders: hydrated,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.get("/:id", async (c) => {
    const order = await deps.orderService.retrieve(c.req.param("id"));

    if (!order) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    const authUser = c.get("authUser");
    const principal = c.get("principal");
    const scopedChannelIds = c.get("scopedSalesChannelIds");
    const isAdmin = Boolean(principal);

    if (
      !isAdmin &&
      scopedChannelIds &&
      order.salesChannelId &&
      !scopedChannelIds.includes(order.salesChannelId)
    ) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }
    const isOwnerByCustomerId = Boolean(
      authUser?.id && order.customerId && order.customerId === authUser.id,
    );
    const isOwnerByEmail =
      Boolean(authUser?.email && order.email) &&
      authUser?.emailVerified !== false &&
      authUser?.email.toLowerCase() === order.email?.toLowerCase();
    const guestToken = c.req.header("x-order-token");
    const hasValidGuestToken = Boolean(
      deps.orderTokenSecret && verifyGuestOrderToken(order.id, guestToken, deps.orderTokenSecret),
    );

    if (!isAdmin && !isOwnerByCustomerId && !isOwnerByEmail && !hasValidGuestToken) {
      throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
    }

    return respond.ok(c, { order: await hydrateOrder(order, deps) });
  });

  return router;
}
