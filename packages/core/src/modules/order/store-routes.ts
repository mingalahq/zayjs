import type { LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type { OrderDTO } from "@zay/types";
import { type Context, Hono } from "hono";
import { requireCustomerAuth } from "#http/middleware/index";
import { NotFoundError, parseJsonBody, parsePagination } from "#http/utils";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import type { PaymentService } from "#modules/payment/payment-service";
import type { ZayHonoEnv } from "#rbac/middleware";
import { hydrateOrder, hydrateOrders } from "./admin-routes.js";
import { guestOrderLookupSchema } from "./order-schemas.js";
import type { OrderService } from "./order-service.js";
import { createGuestOrderToken, verifyGuestOrderToken } from "./order-token.js";

export interface OrderStoreRouteDeps {
  orderService: OrderService;
  paymentService: PaymentService;
  fulfillmentService: FulfillmentService;
  linkRegistry: LinkRegistry;
  /** Secret used to verify signed guest order confirmation tokens on `GET /store/orders/:id`. */
  orderTokenSecret?: string;
}

async function resolveOrderByIdentifier(orderService: OrderService, rawOrderNumber: string) {
  const cleaned = rawOrderNumber.trim();

  if (cleaned.startsWith("ord_")) {
    return orderService.retrieve(cleaned);
  }

  const digits = cleaned.replace(/^#/, "");

  if (/^\d+$/.test(digits)) {
    const displayId = Number.parseInt(digits, 10);

    if (Number.isSafeInteger(displayId) && displayId > 0) {
      return orderService.retrieveByDisplayId(displayId);
    }
  }

  return orderService.retrieve(cleaned);
}

function assertOrderChannelScope(c: Context<ZayHonoEnv>, order: OrderDTO): void {
  const scopedChannelIds = c.get("scopedSalesChannelIds");

  if (
    scopedChannelIds &&
    order.salesChannelId &&
    !scopedChannelIds.includes(order.salesChannelId)
  ) {
    throw new NotFoundError("Order not found");
  }
}

function assertOrderReadAccess(
  c: Context<ZayHonoEnv>,
  order: OrderDTO,
  orderTokenSecret?: string,
): void {
  if (c.get("principal")) {
    return;
  }

  assertOrderChannelScope(c, order);

  const authUser = c.get("authUser");
  const isOwnerByCustomerId = Boolean(
    authUser?.id && order.customerId && order.customerId === authUser.id,
  );
  const isOwnerByEmail =
    Boolean(authUser?.email && order.email) &&
    authUser?.emailVerified !== false &&
    authUser?.email.toLowerCase() === order.email?.toLowerCase();
  const hasValidGuestToken = Boolean(
    orderTokenSecret &&
      verifyGuestOrderToken(order.id, c.req.header("x-order-token"), orderTokenSecret),
  );

  if (!isOwnerByCustomerId && !isOwnerByEmail && !hasValidGuestToken) {
    throw new NotFoundError("Order not found");
  }
}

export function createOrderStoreRouter(deps: OrderStoreRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get(
    "/",
    requireCustomerAuth("Customer authentication required to list orders"),
    async (c) => {
      const authUser = c.get("authUser")!;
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
    },
  );

  router.post("/lookup", async (c) => {
    const body = guestOrderLookupSchema.parse(await parseJsonBody(c));
    const order = await resolveOrderByIdentifier(deps.orderService, body.orderNumber);

    if (!order?.email || !deps.orderTokenSecret) {
      throw new NotFoundError("Order not found");
    }

    assertOrderChannelScope(c, order);

    if (order.email.trim().toLowerCase() !== body.email.trim().toLowerCase()) {
      throw new NotFoundError("Order not found");
    }

    const orderToken = createGuestOrderToken(order.id, deps.orderTokenSecret);

    return respond.ok(c, {
      orderId: order.id,
      orderToken,
    });
  });

  router.get("/:id", async (c) => {
    const order = await deps.orderService.retrieve(c.req.param("id"));

    if (!order) {
      throw new NotFoundError("Order not found");
    }

    assertOrderReadAccess(c, order, deps.orderTokenSecret);

    return respond.ok(c, { order: await hydrateOrder(order, deps) });
  });

  return router;
}
