import type { WorkerMode } from "@zay/config";
import type { LinkStore, ZayDbClient } from "@zay/db";
import type {
  CampaignRepository,
  CatalogTaxonomyRepository,
  IdempotencyRepository,
  LinkRegistry,
  OrderLifecycleRepository,
  OutboxRepository,
  RbacRepository,
  RemoteQueryEngine,
  WebhookRepository,
  WorkflowExecutionRepository,
} from "@zay/db/internal";
import type {
  CacheStore,
  CronQueueAdapter,
  CronSchedulerLike,
  LoadedModuleSummary,
  ModuleAdminMetadata,
  ModuleMigrationPlan,
  OutboxQueueAdapter,
  RateLimitStore,
  RemoteQueryEngineLike,
  ZayConfig,
} from "@zay/module-sdk";
import type { Hono, MiddlewareHandler } from "hono";
import type { ResetPasswordCallbackPayload, ZayAuthInstance } from "#auth/types";
import type { CronScheduler } from "#cron/scheduler";
import type { DurableEventBus } from "#events/durable-event-bus";
import type { WebhookFetchFn } from "#events/types";
import type { CartService } from "#modules/cart/cart-service";
import type { CustomerService } from "#modules/customer/customer-service";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import type { ShippingService } from "#modules/fulfillment/shipping-service";
import type { InventoryService } from "#modules/inventory/inventory-service";
import type { OrderService } from "#modules/order/order-service";
import type { PaymentService } from "#modules/payment/payment-service";
import type { AuditLogService } from "#modules/platform/audit-log-service";
import type { PlatformService } from "#modules/platform/platform-service";
import type { PricingService } from "#modules/pricing/pricing-service";
import type { ProductService } from "#modules/product/product-service";
import type { PromotionService } from "#modules/promotion/promotion-service";
import type { RegionService } from "#modules/region/region-service";
import type { SalesChannelService } from "#modules/sales-channel/sales-channel-service";
import type { StockLocationService } from "#modules/stock-location/stock-location-service";
import type { TaxService } from "#modules/tax/tax-service";
import type { UserInviteService } from "#modules/users/users-service";
import type { ProviderRegistry } from "#providers/registry";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import type { WorkflowEngine } from "#workflow/engine";
import type { buildCompleteCartWorkflow } from "#workflows/complete-cart.workflow";
import type { buildCreateProductsWorkflow } from "#workflows/create-products.workflow";
import type {
  buildCreateOrderClaimWorkflow,
  buildCreateOrderExchangeWorkflow,
} from "#workflows/exchange-and-claim-workflows";
import type {
  buildCreateFulfillmentWorkflow,
  buildRefundPaymentWorkflow,
  buildShipFulfillmentWorkflow,
} from "#workflows/fulfill-and-refund-workflows";
import type { ZayLogger } from "./logger.js";
import type { ModuleServiceRegistry } from "./module-loader.js";
import type { ModuleRegistry } from "./module-registry.js";
import type { LoadedPluginSummary } from "./plugins/types.js";

export interface ZayCoreModules {
  region: RegionService;
  salesChannel: SalesChannelService;
  product: ProductService;
  pricing: PricingService;
  stockLocation: StockLocationService;
  inventory: InventoryService;
  customer: CustomerService;
  promotion: PromotionService;
  cart: CartService;
  payment: PaymentService;
  fulfillment: FulfillmentService;
  shipping: ShippingService;
  tax: TaxService;
  users: UserInviteService;
  order: OrderService;
  platform: PlatformService;
  auditLog: AuditLogService;
}

export interface ZayCoreWorkflows {
  createProducts: ReturnType<typeof buildCreateProductsWorkflow>;
  completeCart: ReturnType<typeof buildCompleteCartWorkflow>;
  createFulfillment: ReturnType<typeof buildCreateFulfillmentWorkflow>;
  shipFulfillment: ReturnType<typeof buildShipFulfillmentWorkflow>;
  refundPayment: ReturnType<typeof buildRefundPaymentWorkflow>;
  createOrderExchange: ReturnType<typeof buildCreateOrderExchangeWorkflow>;
  createOrderClaim: ReturnType<typeof buildCreateOrderClaimWorkflow>;
}

export interface KernelContainerOptions {
  dbClient: ZayDbClient<Record<string, unknown>>;
  linkStore?: LinkStore;
  rbacRepo?: RbacRepository;
  silentNotifications?: boolean;
  webhookFetcher?: WebhookFetchFn;
  /** Replica role: `"all"` (default), `"web"` (HTTP only), or `"worker"` (background workers). */
  workerMode?: WorkerMode;
  /** Optional custom queue adapter (defaults to `LocalOutboxQueue`). */
  outboxQueueAdapter?: OutboxQueueAdapter;
  /** Optional custom cron adapter (defaults to `LocalCronAdapter`). */
  cronAdapter?: CronQueueAdapter;
  /** Optional custom rate limit store (defaults to `InMemoryRateLimitStore`). */
  rateLimitStore?: RateLimitStore;
  /** Optional custom cache store (defaults to `InMemoryCacheStore`). */
  cacheStore?: CacheStore;
}

export interface KernelContainer {
  providers: ProviderRegistry;
  workflows: WorkflowEngine;
  coreWorkflows: ZayCoreWorkflows;
  events: DurableEventBus;
  cron: CronScheduler;
  rateLimitStore: RateLimitStore;
  cacheStore: CacheStore;
  queueMode: string;
  runtimeHealthChecks: Array<() => Promise<void>>;
  runtimeShutdownHooks: Array<() => Promise<void>>;
  workerMode: WorkerMode;
  rbac: RbacService;
  linkRegistry: LinkRegistry;
  remoteQuery: RemoteQueryEngine;
  modules: ZayCoreModules;
  moduleRegistry: ModuleRegistry;
  moduleServices: ModuleServiceRegistry;
  adminExtensions: ModuleAdminMetadata[];
  tables: Record<string, unknown>;
  publicPluginConfig: Record<string, Record<string, unknown>>;
  idempotencyRepo: IdempotencyRepository;
  workflowExecutionRepo: WorkflowExecutionRepository;
  outboxRepo: OutboxRepository;
  webhookRepo: WebhookRepository;
  rbacRepo: RbacRepository;
  catalogTaxonomyRepo: CatalogTaxonomyRepository;
  campaignRepo: CampaignRepository;
  orderLifecycleRepo: OrderLifecycleRepository;
}

export interface ZayKernelOptions {
  dbClient: ZayDbClient<Record<string, unknown>>;
  linkStore?: LinkStore;
  rbacRepo?: RbacRepository;
  silentNotifications?: boolean;
  authMiddleware?: MiddlewareHandler<ZayHonoEnv>;
  authBaseUrl?: string;
  webhookFetcher?: WebhookFetchFn;
  workerMode?: WorkerMode;
  outboxQueueAdapter?: OutboxQueueAdapter;
  cronAdapter?: CronQueueAdapter;
  rateLimitStore?: RateLimitStore;
  cacheStore?: CacheStore;
  moduleBaseDir?: string;
  logger?: ZayLogger;
  onSendResetPassword?: {
    admin?: (payload: ResetPasswordCallbackPayload) => Promise<void> | void;
    storefront?: (payload: ResetPasswordCallbackPayload) => Promise<void> | void;
  };
}

export type KernelState = "created" | "starting" | "running" | "stopping" | "stopped" | "failed";

export interface ZayKernelInternals {
  readonly adminAuth: ZayAuthInstance;
  readonly customerAuth: ZayAuthInstance;
  readonly modules: ZayCoreModules;
  readonly linkRegistry: LinkRegistry;
  readonly remoteQuery: RemoteQueryEngine;
  readonly moduleRegistry: ModuleRegistry;
  readonly tables: Record<string, unknown>;
  readonly idempotencyRepo: IdempotencyRepository;
  readonly workflowExecutionRepo: WorkflowExecutionRepository;
  readonly outboxRepo: OutboxRepository;
  readonly webhookRepo: WebhookRepository;
}

export interface ZayKernel {
  readonly state: KernelState;
  readonly config: ZayConfig;
  readonly app: Hono<ZayHonoEnv>;
  readonly storeApp: Hono<ZayHonoEnv>;
  readonly adminApp: Hono<ZayHonoEnv>;
  readonly providers: ProviderRegistry;
  readonly workflows: WorkflowEngine;
  readonly coreWorkflows: ZayCoreWorkflows;
  readonly createProductsWorkflow: ReturnType<typeof buildCreateProductsWorkflow>;
  readonly events: DurableEventBus;
  readonly cron: CronSchedulerLike;
  readonly workerMode: WorkerMode;
  readonly queueMode: string;
  readonly rbac: RbacService;
  readonly remoteQuery: RemoteQueryEngineLike;
  readonly customModules: LoadedModuleSummary[];
  readonly moduleServices: ModuleServiceRegistry;
  readonly moduleMigrationPlans: ModuleMigrationPlan[];
  readonly adminExtensions: ModuleAdminMetadata[];
  readonly plugins: LoadedPluginSummary[];
  healthCheck(): Promise<void>;
  start(): Promise<void>;
  shutdown(): Promise<void>;
}

export interface RouterBootstrapOptions {
  config: ZayConfig;
  container: KernelContainer;
  adminAuth: ZayAuthInstance;
  customerAuth: ZayAuthInstance;
  dbClient: ZayDbClient<Record<string, unknown>>;
  authMiddleware?: MiddlewareHandler<ZayHonoEnv>;
  /** Secret used to sign guest order tokens; falls back to `loadEnv().authSecret`. */
  orderTokenSecret?: string;
}

export type ExtensionKind = "module" | "plugin";

export type ExtensionLifecyclePhase =
  | "resolve"
  | "validate"
  | "prepare"
  | "register"
  | "initialize"
  | "ready"
  | "shutdown";

export interface RollbackFailure {
  label: string;
  error: unknown;
}

export interface ExtensionLifecycleState {
  name: string;
  kind: ExtensionKind;
  phase: ExtensionLifecyclePhase;
  updatedAt: string;
}

export type DependencySpec = string[] | Record<string, string>;

export interface DependencySortableOptions<TEntry> {
  kindLabel: "module" | "plugin";
  entries: readonly TEntry[];
  alreadyLoadedVersions: ReadonlyMap<string, string>;
  getName(entry: TEntry): string;
  getVersion(entry: TEntry): string;
  getDependencies(entry: TEntry): DependencySpec | undefined;
  getOptionalDependencies(entry: TEntry): readonly string[] | undefined;
}
