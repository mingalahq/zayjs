import { loadEnv } from "@zay/config";
import type { ZayDbClient } from "@zay/db";
import { respond } from "@zay/module-sdk";
import type { ZayConfig } from "@zay/types";
import { Hono, type MiddlewareHandler } from "hono";
import type { ZayAuthInstance } from "../auth/better-auth.js";
import { createAuthRouter, resolveAdminRoles } from "../auth/routes.js";
import {
  createBodyLimitMiddleware,
  createIdempotencyMiddleware,
  createPublishableKeyMiddleware,
  createRateLimitMiddleware,
  createRequestContextMiddleware,
  createSecretKeyAuthMiddleware,
  securityHeadersMiddleware,
} from "../http/middleware/index.js";
import { buildOpenApiSpec } from "../http/openapi.js";
import { handleKernelError } from "../http/utils.js";
import { createCartStoreRouter, createShippingOptionsStoreRouter } from "../modules/cart/routes.js";
import {
  createCustomerAdminRouter,
  createCustomerStoreRouter,
} from "../modules/customer/routes.js";
import {
  createFulfillmentSetsAdminRouter,
  createShippingOptionsAdminRouter,
  createShippingProfilesAdminRouter,
} from "../modules/fulfillment/shipping-routes.js";
import {
  createInventoryAdminRouter,
  createReservationAdminRouter,
} from "../modules/inventory/routes.js";
import {
  createDraftOrdersAdminRouter,
  createOrderAdvancedRouter,
  createRefundReasonsAdminRouter,
  createReturnReasonsAdminRouter,
} from "../modules/order/lifecycle-routes.js";
import { createOrderAdminRouter, createOrderStoreRouter } from "../modules/order/routes.js";
import { createPaymentStoreRouter } from "../modules/payment/routes.js";
import {
  createApiKeysAdminRouter,
  createRbacAdminRouter,
  createStoreConfigStoreRouter,
  createStoreSettingsAdminRouter,
  createUploadsAdminRouter,
  createWorkflowExecutionsAdminRouter,
} from "../modules/platform/routes.js";
import { createPriceListAdminRouter } from "../modules/pricing/routes.js";
import {
  createCategoriesAdminRouter,
  createCategoriesStoreRouter,
  createCollectionsAdminRouter,
  createCollectionsStoreRouter,
  createProductAdminRouter,
  createProductStoreRouter,
  createSearchStoreRouter,
} from "../modules/product/routes.js";
import {
  createProductExtensionsRouter,
  createProductTagsAdminRouter,
  createProductTypesAdminRouter,
} from "../modules/product/taxonomy-routes.js";
import {
  createCampaignsAdminRouter,
  createPromotionRulesAdminRouter,
} from "../modules/promotion/campaign-routes.js";
import { createPromotionAdminRouter } from "../modules/promotion/routes.js";
import { createRegionAdminRouter, createRegionStoreRouter } from "../modules/region/routes.js";
import { createSalesChannelAdminRouter } from "../modules/sales-channel/routes.js";
import { createStockLocationAdminRouter } from "../modules/stock-location/routes.js";
import { createTaxAdminRouter } from "../modules/tax/routes.js";
import { createInvitesAdminRouter, createUsersAdminRouter } from "../modules/users/routes.js";
import {
  createOutboxAdminRouter,
  createQueuesAdminRouter,
  createWebhooksAdminRouter,
} from "../modules/webhooks/routes.js";
import type { ZayHonoEnv } from "../rbac/middleware.js";
import type { KernelContainer } from "./container.js";

export const ZAY_KERNEL_VERSION = "0.1.0";

export interface RouterBootstrapOptions {
  config: ZayConfig;
  container: KernelContainer;
  adminAuth: ZayAuthInstance;
  customerAuth: ZayAuthInstance;
  dbClient: ZayDbClient<Record<string, unknown>>;
  authMiddleware?: MiddlewareHandler<ZayHonoEnv>;
}

export function createKernelApps(opts: RouterBootstrapOptions): {
  app: Hono<ZayHonoEnv>;
  storeApp: Hono<ZayHonoEnv>;
  adminApp: Hono<ZayHonoEnv>;
} {
  const { config, container, adminAuth, customerAuth, dbClient, authMiddleware } = opts;
  const { modules, workflows, coreWorkflows, providers, rbac, linkRegistry } = container;

  const app = new Hono<ZayHonoEnv>();
  const storeApp = new Hono<ZayHonoEnv>();
  const adminApp = new Hono<ZayHonoEnv>();

  app.onError(handleKernelError);
  storeApp.onError(handleKernelError);
  adminApp.onError(handleKernelError);

  // Global edge middleware: request context, structured logging, security headers, body limit
  app.use(
    "*",
    createRequestContextMiddleware({ logRequests: config.server?.logRequests ?? false }),
  );
  app.use("*", securityHeadersMiddleware);
  app.use("*", createBodyLimitMiddleware(config.server?.maxBodyBytes ?? 2 * 1024 * 1024));

  // Rate limit authentication & checkout endpoints
  const rateLimitCfg = config.server?.rateLimit;
  const authRateLimiter = createRateLimitMiddleware({
    windowMs: rateLimitCfg?.windowMs ?? 60_000,
    maxRequests: rateLimitCfg?.maxRequests ?? 120,
    keyPrefix: "auth",
    store: () => container.rateLimitStore,
  });
  const checkoutRateLimiter = createRateLimitMiddleware({
    windowMs: rateLimitCfg?.windowMs ?? 60_000,
    maxRequests: rateLimitCfg?.maxRequests ?? 120,
    keyPrefix: "checkout",
    store: () => container.rateLimitStore,
  });

  app.use("/auth/*", authRateLimiter);
  storeApp.use("/carts/:id/complete", checkoutRateLimiter);

  // Isolated session resolution per actor surface:
  // - /admin/* resolves ONLY adminAuth (zay_admin cookie -> principal)
  // - /store/* resolves ONLY customerAuth (zay_store cookie -> authUser)
  app.use("*", async (c, next) => {
    c.set("principal", null);
    c.set("authUser", null);
    await next();
  });

  adminApp.use("*", async (c, next) => {
    const sessionUser = await adminAuth.resolveUser(c.req.raw.headers);

    if (sessionUser) {
      c.set("authUser", sessionUser);
      const roles = await resolveAdminRoles(container.rbacRepo, sessionUser.id, sessionUser.role);

      if (roles.length > 0) {
        c.set("principal", {
          id: sessionUser.id,
          email: sessionUser.email,
          roles,
        });
      }
    }

    await next();
  });

  storeApp.use("*", async (c, next) => {
    const customerUser = await customerAuth.resolveUser(c.req.raw.headers);

    if (customerUser) {
      c.set("authUser", customerUser);
    }

    await next();
  });

  // Publishable API key scoping on /store/* and Secret API key auth on /admin/*
  storeApp.use(
    "*",
    createPublishableKeyMiddleware(modules.platform, linkRegistry, {
      required: config.server?.requirePublishableKey ?? false,
    }),
  );
  adminApp.use("*", createSecretKeyAuthMiddleware(modules.platform));

  if (authMiddleware) {
    adminApp.use("*", authMiddleware);
    storeApp.use("*", authMiddleware);
  }

  // Idempotency middleware (activates only when `Idempotency-Key` header is supplied)
  const idempotencyMiddleware = createIdempotencyMiddleware(container.idempotencyRepo);
  storeApp.use("*", idempotencyMiddleware);
  adminApp.use("*", idempotencyMiddleware);

  // Mount isolated Auth, Invite, and First-Admin Setup router
  app.route(
    "/auth",
    createAuthRouter({
      adminAuth,
      customerAuth,
      usersService: modules.users,
      rbac,
      rbacRepo: container.rbacRepo,
    }),
  );

  // Liveness, readiness, and OpenAPI 3.1 contract
  app.get("/health", (c) =>
    respond.ok(c, {
      status: "ok",
      framework: "zay",
      version: ZAY_KERNEL_VERSION,
      persistence: "postgres",
      authEnabled: true,
      timestamp: new Date().toISOString(),
    }),
  );

  app.get("/health/ready", async (c) => {
    const started = Date.now();

    try {
      await dbClient.pool.query("SELECT 1");

      for (const check of container.runtimeHealthChecks) {
        await check();
      }

      return respond.ok(c, {
        status: "ready",
        framework: "zay",
        version: ZAY_KERNEL_VERSION,
        persistence: "postgres",
        db: { ok: true, latencyMs: Date.now() - started },
        timestamp: new Date().toISOString(),
      });
    } catch {
      return respond.error(c, {
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        message: "Service readiness check failed",
        details: {
          status: "not_ready",
          db: { ok: false, latencyMs: Date.now() - started },
        },
      });
    }
  });

  let cachedOpenApiSpec: ReturnType<typeof buildOpenApiSpec> | null = null;
  app.get("/openapi.json", (c) => {
    if (!cachedOpenApiSpec) {
      cachedOpenApiSpec = buildOpenApiSpec({
        version: ZAY_KERNEL_VERSION,
      });
    }

    return c.json(cachedOpenApiSpec);
  });

  storeApp.get("/health", (c) =>
    respond.ok(c, {
      status: "ok",
      scope: "store",
      providers: providers.list(),
    }),
  );

  // Mount Core Commerce Module routers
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
  };

  const orderTokenSecret = loadEnv().authSecret;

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
      paymentService: modules.payment,
      linkRegistry,
      workflows,
      completeCartWorkflow: coreWorkflows.completeCart,
      orderTokenSecret,
    }),
  );
  storeApp.route("/orders", createOrderStoreRouter(orderRouteDeps));

  adminApp.route("/regions", createRegionAdminRouter(modules.region, rbac));
  adminApp.route(
    "/sales-channels",
    createSalesChannelAdminRouter(modules.salesChannel, linkRegistry, rbac),
  );
  adminApp.route("/products", createProductAdminRouter(productRouteDeps));
  adminApp.route(
    "/products",
    createProductExtensionsRouter({
      catalogTaxonomyRepo: container.catalogTaxonomyRepo,
      productService: modules.product,
      linkRegistry,
      workflows,
      createProductsWorkflow: coreWorkflows.createProducts,
      rbac,
    }),
  );
  adminApp.route(
    "/product-types",
    createProductTypesAdminRouter(container.catalogTaxonomyRepo, rbac),
  );
  adminApp.route(
    "/product-tags",
    createProductTagsAdminRouter(container.catalogTaxonomyRepo, rbac),
  );
  adminApp.route("/collections", createCollectionsAdminRouter(modules.product, rbac));
  adminApp.route("/product-categories", createCategoriesAdminRouter(modules.product, rbac));
  adminApp.route("/price-lists", createPriceListAdminRouter(modules.pricing, rbac));
  adminApp.route(
    "/stock-locations",
    createStockLocationAdminRouter(modules.stockLocation, linkRegistry, rbac),
  );
  adminApp.route(
    "/inventory-items",
    createInventoryAdminRouter(modules.inventory, rbac, linkRegistry),
  );
  adminApp.route("/reservations", createReservationAdminRouter(modules.inventory, rbac));
  adminApp.route("/customers", createCustomerAdminRouter(modules.customer, rbac));
  adminApp.route("/promotions", createPromotionAdminRouter(modules.promotion, rbac));
  adminApp.route("/promotions", createPromotionRulesAdminRouter(container.campaignRepo, rbac));
  adminApp.route("/campaigns", createCampaignsAdminRouter(container.campaignRepo, rbac));
  adminApp.route("/orders", createOrderAdminRouter(orderRouteDeps));
  adminApp.route(
    "/orders",
    createOrderAdvancedRouter({
      orderLifecycleRepo: container.orderLifecycleRepo,
      orderService: modules.order,
      inventoryService: modules.inventory,
      fulfillmentService: modules.fulfillment,
      linkRegistry,
      events: container.events,
      workflows: container.workflows,
      coreWorkflows: container.coreWorkflows,
      rbac,
    }),
  );
  adminApp.route(
    "/draft-orders",
    createDraftOrdersAdminRouter({
      orderLifecycleRepo: container.orderLifecycleRepo,
      orderService: modules.order,
      paymentService: modules.payment,
      linkRegistry,
      events: container.events,
      rbac,
    }),
  );
  adminApp.route(
    "/return-reasons",
    createReturnReasonsAdminRouter(container.orderLifecycleRepo, rbac),
  );
  adminApp.route(
    "/refund-reasons",
    createRefundReasonsAdminRouter(container.orderLifecycleRepo, rbac),
  );
  adminApp.route("/store", createStoreSettingsAdminRouter(modules.platform, rbac));
  adminApp.route("/api-keys", createApiKeysAdminRouter(modules.platform, rbac, linkRegistry));
  adminApp.route("/uploads", createUploadsAdminRouter(providers, rbac));
  adminApp.route("/rbac", createRbacAdminRouter(rbac));
  adminApp.route("/users", createUsersAdminRouter(modules.users, rbac));
  adminApp.route(
    "/invites",
    createInvitesAdminRouter(
      modules.users,
      rbac,
      providers,
      config.providers?.notification ?? "console",
    ),
  );
  adminApp.route("/tax-regions", createTaxAdminRouter(modules.tax, rbac));
  adminApp.route("/shipping-profiles", createShippingProfilesAdminRouter(modules.shipping, rbac));
  adminApp.route("/fulfillment-sets", createFulfillmentSetsAdminRouter(modules.shipping, rbac));
  adminApp.route("/shipping-options", createShippingOptionsAdminRouter(modules.shipping, rbac));
  adminApp.route(
    "/workflows/executions",
    createWorkflowExecutionsAdminRouter(container.workflowExecutionRepo, rbac, workflows),
  );
  adminApp.route("/webhooks", createWebhooksAdminRouter(container.webhookRepo, rbac));
  adminApp.route("/outbox", createOutboxAdminRouter(container.outboxRepo, container.events, rbac));
  adminApp.route("/queues", createQueuesAdminRouter(container.events, container.cron, rbac));

  return { app, storeApp, adminApp };
}
