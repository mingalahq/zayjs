import { z } from "zod";
import type { CronSchedulerLike, EventBusLike } from "./events.js";
import type { ModuleLinkDefinition, RemoteQueryEngineLike } from "./links.js";
import type { ZayModuleEntry } from "./module.js";
import type { ProviderKind, ProviderMap } from "./providers.js";
import type { PermissionDefinition, RbacServiceLike, RoleDefinition } from "./rbac.js";
import type { RuntimeAdaptersRegistration } from "./runtime.js";
import type { WorkflowEngineLike } from "./workflow.js";

export interface ProviderRegistryLike {
  register<K extends ProviderKind>(kind: K, provider: ProviderMap[K]): void;
  replace?<K extends ProviderKind>(kind: K, provider: ProviderMap[K]): ProviderMap[K] | undefined;
  unregister?<K extends ProviderKind>(kind: K, id: string): boolean;
  get<K extends ProviderKind>(kind: K, id?: string): ProviderMap[K];
  getNotificationByChannel(channel: string): ProviderMap["notification"];
  setDefault<K extends ProviderKind>(kind: K, id: string): void;
  list(): Record<ProviderKind, string[]>;
  listWithDefaults<K extends ProviderKind>(kind: K): Array<{ id: string; isDefault: boolean }>;
  healthCheckAll?(): Promise<void>;
  shutdownAll?(): Promise<void>;
}

export interface ZayPluginContext<TRouter = unknown> {
  readonly pluginName: string;
  readonly providers: ProviderRegistryLike;
  readonly workflows: WorkflowEngineLike;
  readonly events: EventBusLike;
  readonly cron: CronSchedulerLike;
  readonly rbac: RbacServiceLike;
  readonly remoteQuery: RemoteQueryEngineLike;
  /** Mount a Hono sub-router under /store/<basePath> */
  mountStoreRouter(basePath: string, router: TRouter): void;
  /** Mount a Hono sub-router under /admin/<basePath> */
  mountAdminRouter(basePath: string, router: TRouter): void;
  /** Register Drizzle tables owned by this plugin */
  registerTables(tables: Record<string, unknown>): void;
  /** Register defineLink cross-module links */
  registerLinks(links: ModuleLinkDefinition[]): void;
  /** Expose safe public configuration to storefronts via `GET /store/store` (`store.pluginConfig[namespace]`). */
  registerPublicConfig(namespace: string, data: Record<string, unknown>): void;
  /** Swap runtime infrastructure adapters (queues, cron, rate-limit, cache, health checks). */
  registerRuntimeAdapters(adapters: RuntimeAdaptersRegistration): void;
}

export interface ZayPluginCompatibility {
  /** SemVer range of compatible `@zay/core` versions (e.g. `"^0.1.0"`, `">=0.1.0 <1.0.0"`). */
  core?: string;
}

export type ZayPluginDependencies = string[] | Record<string, string>;

export interface ZayPlugin<TRouter = unknown> {
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  /** Compatible Zay framework version constraints. */
  readonly compatibility?: ZayPluginCompatibility;
  /** Required peer plugins (array of names or map of plugin name -> SemVer range). */
  readonly dependencies?: ZayPluginDependencies;
  /** Optional peer plugins ordered before this plugin when both are installed. */
  readonly optionalDependencies?: string[];
  /** Capabilities provided by this plugin (e.g. `["storage", "presign"]`). */
  readonly capabilities?: string[];
  readonly tables?: Record<string, unknown>;
  readonly links?: ModuleLinkDefinition[];
  readonly permissions?: PermissionDefinition[];
  readonly roles?: RoleDefinition[];
  setup(ctx: ZayPluginContext<TRouter>): Promise<void> | void;
  teardown?(): Promise<void> | void;
}

export const zayPluginMetadataSchema = z.object({
  name: z.string().trim().min(1, "Plugin name is required"),
  version: z.string().trim().min(1, "Plugin version is required"),
  description: z.string().optional(),
  compatibility: z
    .object({
      core: z.string().min(1).optional(),
    })
    .optional(),
  dependencies: z.union([z.array(z.string().min(1)), z.record(z.string().min(1))]).optional(),
  optionalDependencies: z.array(z.string().min(1)).optional(),
  capabilities: z.array(z.string().min(1)).optional(),
});

export interface ZayProviderOptions {
  flatRateShippingAmount?: number;
  flatRateTaxRate?: number;
  localStorageDir?: string;
}

export interface ZayPluginDeclaration {
  /** Package name or module specifier to dynamically import (e.g. `"@zay/storage-s3"`). */
  resolve: string;
  /** Plugin options passed to the module's default factory export. */
  options?: Record<string, unknown>;
}

export type ZayPluginEntry<TRouter = unknown> = ZayPlugin<TRouter> | ZayPluginDeclaration;

export interface ZayConfig {
  server?: {
    port?: number;
    corsOrigins?: readonly string[];
    requirePublishableKey?: boolean;
    rateLimit?: {
      windowMs?: number;
      maxRequests?: number;
      authMax?: number;
      trustProxy?: boolean | number | "loopback";
    };
    maxBodyBytes?: number;
    logRequests?: boolean;
  };
  database?: {
    url?: string;
  };
  providers?: Partial<Record<ProviderKind, string>>;
  providerOptions?: ZayProviderOptions;
  plugins?: ZayPluginEntry[];
  modules?: ZayModuleEntry[];
}

export function definePlugin<TRouter = unknown>(plugin: ZayPlugin<TRouter>): ZayPlugin<TRouter> {
  zayPluginMetadataSchema.parse({
    name: plugin.name,
    version: plugin.version,
    description: plugin.description,
    compatibility: plugin.compatibility,
    dependencies: plugin.dependencies,
    optionalDependencies: plugin.optionalDependencies,
    capabilities: plugin.capabilities,
  });

  return plugin;
}

export function defineConfig(config: ZayConfig): ZayConfig {
  return config;
}
