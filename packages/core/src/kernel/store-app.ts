import { respond } from "@zay/module-sdk";
import type { ZayConfig } from "@zay/types";
import { Hono, type MiddlewareHandler } from "hono";
import type { ZayAuthInstance } from "#auth/types";
import { createPublishableKeyMiddleware } from "#http/middleware/index";
import { handleKernelError } from "#http/utils";
import { createCartStoreRouter, createShippingOptionsStoreRouter } from "#modules/cart/cart-routes";
import { createCustomerStoreRouter } from "#modules/customer/customer-routes";
import { createOrderStoreRouter } from "#modules/order/store-routes";
import { createPaymentStoreRouter } from "#modules/payment/payment-routes";
import { createStoreConfigStoreRouter } from "#modules/platform/store-config-routes";
import {
  createCategoriesStoreRouter,
  createCollectionsStoreRouter,
} from "#modules/product/collections-categories-routes";
import { createProductStoreRouter, createSearchStoreRouter } from "#modules/product/store-routes";
import { createRegionStoreRouter } from "#modules/region/region-routes";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { KernelRateLimiters } from "./rate-limiters.js";
import type { KernelContainer } from "./types.js";

export interface StoreAppOptions {
  config: ZayConfig;
  container: KernelContainer;
  customerAuth: ZayAuthInstance;
  rateLimiters: KernelRateLimiters;
  csrfMiddleware: MiddlewareHandler<ZayHonoEnv>;
  idempotencyMiddleware: MiddlewareHandler<ZayHonoEnv>;
  orderTokenSecret: string;
  authMiddleware?: MiddlewareHandler<ZayHonoEnv>;
}

/**
 * Builds the isolated `/store/*` Hono sub-application:
 * customer cookie session resolution, publishable key scoping,
 * storefront rate limits, CSRF protection, idempotency, and store routes.
 */
export function createStoreApp(opts: StoreAppOptions): Hono<ZayHonoEnv> {
  const {
    config,
    container,
    customerAuth,
    rateLimiters,
    csrfMiddleware,
    idempotencyMiddleware,
    orderTokenSecret,
    authMiddleware,
  } = opts;
  const { modules, workflows, coreWorkflows, providers, rbac, linkRegistry } = container;

  const storeApp = new Hono<ZayHonoEnv>();
  storeApp.onError(handleKernelError);

  storeApp.on("POST", "/carts", rateLimiters.storeCartCreate);
  storeApp.on("GET", "/search", rateLimiters.storeSearch);
  storeApp.use("/carts/:id/complete", rateLimiters.checkout);
  storeApp.on("POST", "/carts/:id/promotions", rateLimiters.promoApply);
  storeApp.on("POST", "/carts/:id/payment-sessions", rateLimiters.paymentSession);
  storeApp.on("POST", "/webhooks/payments/:providerId", rateLimiters.paymentWebhook);
  storeApp.on("POST", "/orders/lookup", rateLimiters.orderLookup);
  storeApp.on("GET", "/orders/:id", rateLimiters.orderLookup);
  storeApp.use("*", csrfMiddleware);

  // Isolated customer session resolution (`zay_store` cookie -> `authUser`)
  storeApp.use("*", async (c, next) => {
    const customerUser = await customerAuth.resolveUser(c.req.raw.headers);

    if (customerUser) {
      c.set("authUser", customerUser);
    }

    await next();
  });

  storeApp.use(
    "*",
    createPublishableKeyMiddleware(modules.platform, linkRegistry, {
      required: config.server?.requirePublishableKey ?? false,
    }),
  );

  if (authMiddleware) {
    storeApp.use("*", authMiddleware);
  }

  storeApp.use("*", idempotencyMiddleware);

  storeApp.get("/health", (c) =>
    respond.ok(c, {
      status: "ok",
      scope: "store",
      providers: providers.list(),
    }),
  );

  const productRouteDeps = {
    productService: modules.product,
    pricingService: modules.pricing,
    inventoryService: modules.inventory,
    regionService: modules.region,
    salesChannelService: modules.salesChannel,
    linkRegistry,
    workflows,
    createProductsWorkflow: coreWorkflows.createProducts,
    rbac,
    auditLogService: modules.auditLog,
  };

  const orderRouteDeps = {
    orderService: modules.order,
    paymentService: modules.payment,
    fulfillmentService: modules.fulfillment,
    inventoryService: modules.inventory,
    linkRegistry,
    workflows,
    createFulfillmentWorkflow: coreWorkflows.createFulfillment,
    shipFulfillmentWorkflow: coreWorkflows.shipFulfillment,
    refundPaymentWorkflow: coreWorkflows.refundPayment,
    rbac,
    auditLogService: modules.auditLog,
    orderTokenSecret,
  };

  storeApp.route(
    "/store",
    createStoreConfigStoreRouter(modules.platform, container.publicPluginConfig),
  );
  storeApp.route(
    "/",
    createPaymentStoreRouter({
      providers,
      cartService: modules.cart,
      paymentService: modules.payment,
      orderService: modules.order,
      inventoryService: modules.inventory,
      regionService: modules.region,
      linkRegistry,
      events: container.events,
    }),
  );
  storeApp.route("/search", createSearchStoreRouter(providers));
  storeApp.route("/regions", createRegionStoreRouter(modules.region));
  storeApp.route("/products", createProductStoreRouter(productRouteDeps));
  storeApp.route("/collections", createCollectionsStoreRouter(modules.product));
  storeApp.route("/product-categories", createCategoriesStoreRouter(modules.product));
  storeApp.route(
    "/shipping-options",
    createShippingOptionsStoreRouter(modules.region, providers, modules.shipping),
  );
  storeApp.route("/customers", createCustomerStoreRouter(modules.customer));
  storeApp.route(
    "/carts",
    createCartStoreRouter({
      cartService: modules.cart,
      workflows,
      completeCartWorkflow: coreWorkflows.completeCart,
      orderTokenSecret,
    }),
  );
  storeApp.route("/orders", createOrderStoreRouter(orderRouteDeps));

  return storeApp;
}
