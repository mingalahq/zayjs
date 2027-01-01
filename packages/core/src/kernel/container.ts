import type { WorkerMode } from "@zay/config";
import {
  allCoreTables,
  type CampaignRepository,
  type CatalogTaxonomyRepository,
  coreLinks,
  createRemoteQuery,
  type IdempotencyRepository,
  LinkRegistry,
  type OrderLifecycleRepository,
  type OutboxRepository,
  PostgresAuditLogRepository,
  PostgresCampaignRepository,
  PostgresCartRepository,
  PostgresCatalogTaxonomyRepository,
  PostgresCustomerRepository,
  PostgresFulfillmentRepository,
  PostgresIdempotencyRepository,
  PostgresInventoryRepository,
  PostgresLinkStore,
  PostgresOrderLifecycleRepository,
  PostgresOrderRepository,
  PostgresOutboxRepository,
  PostgresPaymentRepository,
  PostgresPlatformRepository,
  PostgresPricingRepository,
  PostgresProductRepository,
  PostgresPromotionRepository,
  PostgresRbacRepository,
  PostgresRegionRepository,
  PostgresSalesChannelRepository,
  PostgresShippingRepository,
  PostgresStockLocationRepository,
  PostgresTaxRepository,
  PostgresUserInviteRepository,
  PostgresWebhookRepository,
  PostgresWorkflowExecutionRepository,
  type RbacRepository,
  type WebhookRepository,
  type WorkflowExecutionRepository,
} from "@zay/db/internal";
import type { CacheStore, OutboxQueueAdapter, RateLimitStore, ZayConfig } from "@zay/types";
import { CronScheduler } from "#cron/scheduler";
import { DurableEventBus } from "#events/durable-event-bus";
import { LocalOutboxQueue } from "#events/local-outbox-queue";
import { InMemoryCacheStore } from "#http/cache";
import { InMemoryRateLimitStore } from "#http/middleware/rate-limit";
import { CartService } from "#modules/cart/cart-service";
import { CustomerService } from "#modules/customer/customer-service";
import { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import { ShippingService } from "#modules/fulfillment/shipping-service";
import { InventoryService } from "#modules/inventory/inventory-service";
import { OrderService } from "#modules/order/order-service";
import { PaymentService } from "#modules/payment/payment-service";
import { AuditLogService } from "#modules/platform/audit-log-service";
import { PlatformService } from "#modules/platform/platform-service";
import { PricingService } from "#modules/pricing/pricing-service";
import { ProductService } from "#modules/product/product-service";
import { PromotionService } from "#modules/promotion/promotion-service";
import { RegionService } from "#modules/region/region-service";
import { SalesChannelService } from "#modules/sales-channel/sales-channel-service";
import { StockLocationService } from "#modules/stock-location/stock-location-service";
import { DatabaseTaxProvider, TaxService } from "#modules/tax/tax-service";
import { UserInviteService } from "#modules/users/users-service";
import { BasicSearchProvider } from "#providers/defaults/basic-search-provider";
import { ConsoleNotificationProvider } from "#providers/defaults/console-notification-provider";
import { FlatRateFulfillmentProvider } from "#providers/defaults/flat-rate-fulfillment-provider";
import { FlatRateTaxProvider } from "#providers/defaults/flat-rate-tax-provider";
import { LocalDiskStorageProvider } from "#providers/defaults/local-disk-storage-provider";
import { ManualPaymentProvider } from "#providers/defaults/manual-payment-provider";
import { ProviderRegistry } from "#providers/registry";
import { RbacService } from "#rbac/rbac-service";
import { WorkflowEngine } from "#workflow/engine";
import { buildCompleteCartWorkflow } from "#workflows/complete-cart-workflow";
import { buildCreateProductsWorkflow } from "#workflows/create-products-workflow";
import {
  buildCreateOrderClaimWorkflow,
  buildCreateOrderExchangeWorkflow,
} from "#workflows/exchange-and-claim-workflows";
import {
  buildCreateFulfillmentWorkflow,
  buildRefundPaymentWorkflow,
  buildShipFulfillmentWorkflow,
} from "#workflows/fulfill-and-refund-workflows";
import { ModuleServiceRegistry } from "./module-loader.js";
import { ModuleRegistry } from "./module-registry.js";
import type {
  KernelContainer,
  KernelContainerOptions,
  ZayCoreModules,
  ZayCoreWorkflows,
} from "./types.js";

export function createKernelContainer(
  config: ZayConfig,
  options: KernelContainerOptions,
): KernelContainer {
  const db = options.dbClient.db;

  const idempotencyRepo: IdempotencyRepository = new PostgresIdempotencyRepository(db);
  const workflowExecutionRepo: WorkflowExecutionRepository =
    new PostgresWorkflowExecutionRepository(db);
  const outboxRepo: OutboxRepository = new PostgresOutboxRepository(db);
  const webhookRepo: WebhookRepository = new PostgresWebhookRepository(db);
  const rbacRepo: RbacRepository = options.rbacRepo ?? new PostgresRbacRepository(db);
  const catalogTaxonomyRepo: CatalogTaxonomyRepository = new PostgresCatalogTaxonomyRepository(db);
  const campaignRepo: CampaignRepository = new PostgresCampaignRepository(db);
  const orderLifecycleRepo: OrderLifecycleRepository = new PostgresOrderLifecycleRepository(db);

  const workerMode: WorkerMode = options.workerMode ?? "all";
  const runWorker = workerMode !== "web";

  const outboxQueueAdapter: OutboxQueueAdapter =
    options.outboxQueueAdapter ?? new LocalOutboxQueue();
  const rateLimitStore: RateLimitStore = options.rateLimitStore ?? new InMemoryRateLimitStore();
  const cacheStore: CacheStore = options.cacheStore ?? new InMemoryCacheStore();
  const queueMode = options.outboxQueueAdapter ? "custom" : "local";
  const runtimeHealthChecks: Array<() => Promise<void>> = [];
  const runtimeShutdownHooks: Array<() => Promise<void>> = [];

  const providers = new ProviderRegistry();
  const workflows = new WorkflowEngine(workflowExecutionRepo);
  const events = new DurableEventBus({
    outboxRepo,
    webhookRepo,
    fetcher: options.webhookFetcher,
    queueAdapter: outboxQueueAdapter,
    runWorker,
  });
  const cron = new CronScheduler({
    adapter: options.cronAdapter,
    runWorker,
  });

  cron.schedule("zay:outbox-sweep", "* * * * *", async () => {
    await events.flush(50);
  });
  cron.schedule("zay:workflow-recovery", "*/5 * * * *", async () => {
    await workflows.recoverStaleRuns(5 * 60_000);
  });
  cron.schedule("zay:idempotency-purge", "0 * * * *", async () => {
    await idempotencyRepo.purgeExpired?.();
  });

  const rbac = new RbacService(rbacRepo);

  const flatTaxFallback = new FlatRateTaxProvider(config.providerOptions?.flatRateTaxRate);
  const taxService = new TaxService(new PostgresTaxRepository(db));

  // Register built-in zero-plugin providers early so domain services can resolve them
  providers.register("payment", new ManualPaymentProvider());
  providers.register(
    "fulfillment",
    new FlatRateFulfillmentProvider(config.providerOptions?.flatRateShippingAmount),
  );
  providers.register("tax", new DatabaseTaxProvider(taxService, flatTaxFallback));
  providers.register("tax", flatTaxFallback);
  providers.register(
    "storage",
    new LocalDiskStorageProvider(config.providerOptions?.localStorageDir),
  );
  providers.register(
    "notification",
    new ConsoleNotificationProvider(options.silentNotifications ?? false),
  );
  providers.register("search", new BasicSearchProvider());

  const publicPluginConfig: Record<string, Record<string, unknown>> = {};

  const resolvedLinkStore = options.linkStore ?? new PostgresLinkStore(db);

  const linkRegistry = new LinkRegistry(resolvedLinkStore);

  for (const link of coreLinks) {
    linkRegistry.register(link);
  }

  const remoteQuery = createRemoteQuery(linkRegistry);
  const tables: Record<string, unknown> = { ...allCoreTables };

  const regionService = new RegionService(new PostgresRegionRepository(db), events);
  const salesChannelService = new SalesChannelService(
    new PostgresSalesChannelRepository(db),
    events,
  );
  const productService = new ProductService(new PostgresProductRepository(db), events);
  const pricingService = new PricingService(new PostgresPricingRepository(db));
  const stockLocationService = new StockLocationService(
    new PostgresStockLocationRepository(db),
    events,
  );
  const inventoryService = new InventoryService(new PostgresInventoryRepository(db), events);
  const customerService = new CustomerService(new PostgresCustomerRepository(db), events);
  const promotionService = new PromotionService(new PostgresPromotionRepository(db), campaignRepo);
  const shippingService = new ShippingService(new PostgresShippingRepository(db), linkRegistry);
  const cartService = new CartService({
    repo: new PostgresCartRepository(db),
    regionService,
    productService,
    pricingService,
    promotionService,
    customerService,
    shippingService,
    linkRegistry,
    providers,
    events,
  });
  const paymentService = new PaymentService(
    new PostgresPaymentRepository(db),
    providers,
    events,
    idempotencyRepo,
  );
  const fulfillmentService = new FulfillmentService(
    new PostgresFulfillmentRepository(db),
    providers,
    events,
    inventoryService,
    linkRegistry,
  );
  const userInviteService = new UserInviteService(new PostgresUserInviteRepository(db));
  const orderService = new OrderService(new PostgresOrderRepository(db), events);
  const platformService = new PlatformService(new PostgresPlatformRepository(db));
  const auditLogService = new AuditLogService(new PostgresAuditLogRepository(db));

  const modules: ZayCoreModules = {
    region: regionService,
    salesChannel: salesChannelService,
    product: productService,
    pricing: pricingService,
    stockLocation: stockLocationService,
    inventory: inventoryService,
    customer: customerService,
    promotion: promotionService,
    cart: cartService,
    payment: paymentService,
    fulfillment: fulfillmentService,
    shipping: shippingService,
    tax: taxService,
    users: userInviteService,
    order: orderService,
    platform: platformService,
    auditLog: auditLogService,
  };

  const coreWorkflows: ZayCoreWorkflows = {
    createProducts: buildCreateProductsWorkflow({
      productService,
      pricingService,
      salesChannelService,
      linkRegistry,
      events,
    }),
    completeCart: buildCompleteCartWorkflow({
      cartService,
      inventoryService,
      stockLocationService,
      paymentService,
      orderService,
      promotionService,
      customerService,
      productService,
      regionService,
      linkRegistry,
      providers,
      events,
    }),
    createFulfillment: buildCreateFulfillmentWorkflow({
      orderService,
      fulfillmentService,
      linkRegistry,
      events,
      inventoryService,
      stockLocationService,
    }),
    shipFulfillment: buildShipFulfillmentWorkflow({
      fulfillmentService,
    }),
    refundPayment: buildRefundPaymentWorkflow({
      orderService,
      paymentService,
      linkRegistry,
      events,
    }),
    createOrderExchange: buildCreateOrderExchangeWorkflow({
      orderService,
      orderLifecycleRepo,
      productService,
      pricingService,
      regionService,
      inventoryService,
      stockLocationService,
      paymentService,
      fulfillmentService,
      linkRegistry,
      events,
    }),
    createOrderClaim: buildCreateOrderClaimWorkflow({
      orderService,
      orderLifecycleRepo,
      productService,
      pricingService,
      regionService,
      inventoryService,
      stockLocationService,
      paymentService,
      fulfillmentService,
      linkRegistry,
      events,
    }),
  };

  workflows.registerWorkflow(coreWorkflows.createProducts);
  workflows.registerWorkflow(coreWorkflows.completeCart);
  workflows.registerWorkflow(coreWorkflows.createFulfillment);
  workflows.registerWorkflow(coreWorkflows.shipFulfillment);
  workflows.registerWorkflow(coreWorkflows.refundPayment);
  workflows.registerWorkflow(coreWorkflows.createOrderExchange);
  workflows.registerWorkflow(coreWorkflows.createOrderClaim);

  return {
    providers,
    workflows,
    coreWorkflows,
    events,
    cron,
    rateLimitStore,
    cacheStore,
    queueMode,
    runtimeHealthChecks,
    runtimeShutdownHooks,
    workerMode,
    rbac,
    linkRegistry,
    remoteQuery,
    modules,
    moduleRegistry: new ModuleRegistry(),
    moduleServices: new ModuleServiceRegistry(),
    adminExtensions: [],
    tables,
    publicPluginConfig,
    idempotencyRepo,
    workflowExecutionRepo,
    outboxRepo,
    webhookRepo,
    rbacRepo,
    catalogTaxonomyRepo,
    campaignRepo,
    orderLifecycleRepo,
  };
}
