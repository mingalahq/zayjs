import type { ZayConfig } from "@zay/types";
import { Hono, type MiddlewareHandler } from "hono";
import type { ZayAuthInstance } from "#auth/types";
import { resolveAdminRoles } from "#auth/routes";
import { createSecretKeyAuthMiddleware } from "#http/middleware/index";
import { handleKernelError } from "#http/utils";
import { createCustomerAdminRouter } from "#modules/customer/customer-routes";
import {
  createFulfillmentSetsAdminRouter,
  createShippingOptionsAdminRouter,
  createShippingProfilesAdminRouter,
} from "#modules/fulfillment/shipping-routes";
import {
  createInventoryAdminRouter,
  createReservationAdminRouter,
} from "#modules/inventory/inventory-routes";
import { createOrderAdminRouter } from "#modules/order/admin-routes";
import { createDraftOrdersAdminRouter } from "#modules/order/draft-orders-routes";
import {
  createRefundReasonsAdminRouter,
  createReturnReasonsAdminRouter,
} from "#modules/order/reasons-routes";
import { createOrderAdvancedRouter } from "#modules/order/returns-exchanges-routes";
import { createApiKeysAdminRouter } from "#modules/platform/api-keys-routes";
import { createAuditLogsAdminRouter } from "#modules/platform/audit-logs-routes";
import { createWorkflowExecutionsAdminRouter } from "#modules/platform/kernel-meta-routes";
import { createRbacAdminRouter } from "#modules/platform/rbac-routes";
import { createStoreSettingsAdminRouter } from "#modules/platform/store-config-routes";
import { createUploadsAdminRouter } from "#modules/platform/media-routes";
import { createPriceListAdminRouter } from "#modules/pricing/pricing-routes";
import { createProductAdminRouter } from "#modules/product/admin-routes";
import {
  createCategoriesAdminRouter,
  createCollectionsAdminRouter,
} from "#modules/product/collections-categories-routes";
import {
  createProductExtensionsRouter,
  createProductTagsAdminRouter,
  createProductTypesAdminRouter,
} from "#modules/product/taxonomy-routes";
import {
  createCampaignsAdminRouter,
  createPromotionRulesAdminRouter,
} from "#modules/promotion/campaign-routes";
import { createPromotionAdminRouter } from "#modules/promotion/promotion-routes";
import { createRegionAdminRouter } from "#modules/region/region-routes";
import { createSalesChannelAdminRouter } from "#modules/sales-channel/sales-channel-routes";
import { createStockLocationAdminRouter } from "#modules/stock-location/stock-location-routes";
import { createTaxAdminRouter } from "#modules/tax/tax-routes";
import { createInvitesAdminRouter, createUsersAdminRouter } from "#modules/users/users-routes";
import {
  createOutboxAdminRouter,
  createQueuesAdminRouter,
  createWebhooksAdminRouter,
} from "#modules/webhooks/webhooks-routes";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { KernelRateLimiters } from "./rate-limiters.js";
import type { KernelContainer } from "./types.js";

export interface AdminAppOptions {
  config: ZayConfig;
  container: KernelContainer;
  adminAuth: ZayAuthInstance;
  rateLimiters: KernelRateLimiters;
  csrfMiddleware: MiddlewareHandler<ZayHonoEnv>;
  idempotencyMiddleware: MiddlewareHandler<ZayHonoEnv>;
  allowedOrigins: readonly string[];
  orderTokenSecret: string;
  authMiddleware?: MiddlewareHandler<ZayHonoEnv>;
}

/**
 * Builds the isolated `/admin/*` Hono sub-application:
 * admin cookie session + live RBAC resolution, secret API key auth,
 * admin rate limits, CSRF protection, idempotency, and admin routes.
 */
export function createAdminApp(opts: AdminAppOptions): Hono<ZayHonoEnv> {
  const {
    config,
    container,
    adminAuth,
    rateLimiters,
    csrfMiddleware,
    idempotencyMiddleware,
    allowedOrigins,
    orderTokenSecret,
    authMiddleware,
  } = opts;
  const { modules, workflows, coreWorkflows, providers, rbac, linkRegistry } = container;

  const adminApp = new Hono<ZayHonoEnv>();
  adminApp.onError(handleKernelError);

  adminApp.on(["POST", "PUT", "PATCH", "DELETE"], "*", rateLimiters.adminMutation);
  adminApp.on("POST", "/uploads", rateLimiters.adminUpload);
  adminApp.use("*", csrfMiddleware);
  adminApp.on("POST", "/products/import/csv", rateLimiters.adminCsvImport);

  // Isolated admin session resolution (`zay_admin` cookie -> live RBAC `principal`)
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

  adminApp.use("*", createSecretKeyAuthMiddleware(modules.platform));

  if (authMiddleware) {
    adminApp.use("*", authMiddleware);
  }

  adminApp.use("*", idempotencyMiddleware);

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
  adminApp.route(
    "/price-lists",
    createPriceListAdminRouter(modules.pricing, rbac, modules.auditLog),
  );
  adminApp.route(
    "/stock-locations",
    createStockLocationAdminRouter(modules.stockLocation, linkRegistry, rbac),
  );
  adminApp.route(
    "/inventory-items",
    createInventoryAdminRouter(modules.inventory, rbac, linkRegistry, modules.auditLog),
  );
  adminApp.route("/reservations", createReservationAdminRouter(modules.inventory, rbac));
  adminApp.route("/customers", createCustomerAdminRouter(modules.customer, rbac));
  adminApp.route(
    "/promotions",
    createPromotionAdminRouter(modules.promotion, rbac, modules.auditLog),
  );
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
      regionService: modules.region,
      inventoryService: modules.inventory,
      stockLocationService: modules.stockLocation,
      productService: modules.product,
      auditLogService: modules.auditLog,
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
  adminApp.route(
    "/store",
    createStoreSettingsAdminRouter(modules.platform, rbac, modules.auditLog),
  );
  adminApp.route(
    "/api-keys",
    createApiKeysAdminRouter(modules.platform, rbac, linkRegistry, modules.auditLog),
  );
  adminApp.route("/audit-logs", createAuditLogsAdminRouter(modules.auditLog, rbac));
  adminApp.route("/uploads", createUploadsAdminRouter(providers, rbac));
  adminApp.route("/rbac", createRbacAdminRouter(rbac, modules.auditLog));
  adminApp.route("/users", createUsersAdminRouter(modules.users, rbac, modules.auditLog));
  adminApp.route(
    "/invites",
    createInvitesAdminRouter(
      modules.users,
      rbac,
      providers,
      config.providers?.notification ?? "console",
      [...allowedOrigins],
      modules.auditLog,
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
  adminApp.route(
    "/webhooks",
    createWebhooksAdminRouter(container.webhookRepo, rbac, modules.auditLog),
  );
  adminApp.route("/outbox", createOutboxAdminRouter(container.outboxRepo, container.events, rbac));
  adminApp.route("/queues", createQueuesAdminRouter(container.events, container.cron, rbac));

  return adminApp;
}
