import { z } from "zod";
import type { AdminZoneName } from "./admin.js";
import type { CronSchedulerLike, EventBusLike } from "./events.js";
import type { ModuleLinkDefinition, RemoteQueryEngineLike } from "./links.js";
import type { ProviderRegistryLike } from "./plugin.js";
import type {
  PermissionDefinition,
  PermissionString,
  RbacServiceLike,
  RoleDefinition,
} from "./rbac.js";
import type { WorkflowEngineLike } from "./workflow.js";

export type ModuleDistribution = "private" | "public";

export type ModuleTrustLevel = "scoped" | "trusted";

export type ModuleAuthor =
  | string
  | {
      name: string;
      email?: string;
      url?: string;
    };

export interface ModuleCompatibility {
  /** SemVer range of compatible `@zay/core` versions (e.g. `"^0.1.0"`). */
  core?: string;
  /** SemVer range of compatible `@zay/module-sdk` versions (e.g. `"^0.1.0"`). */
  sdk?: string;
}

export type ModuleDependencies = string[] | Record<string, string>;

export interface ModuleManifest {
  /** Unique module identifier (e.g. `"member-voucher"` or `"@mgl/zay-module-wishlist"`). */
  readonly name: string;
  /** SemVer version of this module. */
  readonly version: string;
  readonly description?: string;
  readonly author?: ModuleAuthor;
  /** Distribution visibility (`"private"` or `"public"`). Uses the exact same runtime contract. */
  readonly distribution?: ModuleDistribution;
  readonly compatibility?: ModuleCompatibility;
  /** Required peer modules (array of names or map of module name -> SemVer range). */
  readonly dependencies?: ModuleDependencies;
  /** Optional peer modules ordered before this module when both are installed. */
  readonly optionalDependencies?: string[];
  /** Capabilities exposed by this module (e.g. `["reservations", "menu"]`). */
  readonly capabilities?: string[];
  /** Explicit database table prefix owned by this module (defaults to `mod_<slug>_`). */
  readonly tablePrefix?: string;
  /** Trust boundary for database queries (`"scoped"` by default; `"trusted"` permits cross-module reads). */
  readonly trustLevel?: ModuleTrustLevel;
  /** Explicit read-only table names this scoped module is permitted to SELECT from. */
  readonly readAccess?: string[];
}

export const moduleManifestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Module name is required")
    .regex(
      /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/,
      "Module name must be a valid package or slug identifier",
    ),
  version: z.string().trim().min(1, "Module version is required"),
  description: z.string().optional(),
  author: z
    .union([
      z.string().min(1),
      z.object({
        name: z.string().min(1),
        email: z.string().email().optional(),
        url: z.string().url().optional(),
      }),
    ])
    .optional(),
  distribution: z.enum(["private", "public"]).optional().default("private"),
  compatibility: z
    .object({
      core: z.string().min(1).optional(),
      sdk: z.string().min(1).optional(),
    })
    .optional(),
  dependencies: z.union([z.array(z.string().min(1)), z.record(z.string().min(1))]).optional(),
  optionalDependencies: z.array(z.string().min(1)).optional(),
  capabilities: z.array(z.string().min(1)).optional(),
  tablePrefix: z
    .string()
    .trim()
    .regex(/^mod_[a-z][a-z0-9_]*_$/, "tablePrefix must match ^mod_[a-z][a-z0-9_]*_$")
    .optional(),
  trustLevel: z.enum(["scoped", "trusted"]).optional().default("scoped"),
  readAccess: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[a-z][a-z0-9_]*$/, "readAccess entries must be valid SQL table names"),
    )
    .optional(),
});

export interface ModuleMigrationEntry {
  readonly id: string;
  readonly description?: string;
  readonly upSql: string;
  readonly downSql?: string;
}

export interface ModuleDatabaseDeclaration {
  readonly tablePrefix?: string;
  readonly tables?: Record<string, unknown>;
  readonly migrations?: ModuleMigrationEntry[];
}

export interface ModuleMigrationPlan {
  readonly moduleName: string;
  readonly moduleVersion: string;
  readonly tablePrefix: string;
  readonly ownedTables: string[];
  readonly migrations: Array<{
    id: string;
    description?: string;
    hasDownSql: boolean;
  }>;
  readonly autoRunAtStartup: false;
}

export interface ModuleAdminNavItem {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly icon?: string;
  readonly order?: number;
  readonly requiredPermission?: PermissionString;
}

export interface ModuleAdminMetadata {
  readonly navigation?: ModuleAdminNavItem[];
  readonly widgets?: Array<{
    id: string;
    zone: AdminZoneName;
    order?: number;
    requiredPermission?: PermissionString;
  }>;
  readonly routes?: Array<{
    id: string;
    path: string;
    label: string;
    icon?: string;
    requiredPermission?: PermissionString;
  }>;
}

export interface ModuleScopedTableAccess<TRow = Record<string, unknown>> {
  readonly tableName: string;
  findById(id: string, idColumn?: string): Promise<TRow | null>;
  findMany(options?: {
    where?: Record<string, unknown>;
    limit?: number;
    offset?: number;
    orderBy?: { column: string; direction?: "asc" | "desc" };
  }): Promise<TRow[]>;
  insert(values: Record<string, unknown>): Promise<TRow>;
  updateById(id: string, patch: Record<string, unknown>, idColumn?: string): Promise<TRow | null>;
  deleteById(id: string, idColumn?: string): Promise<boolean>;
}

export interface ModuleDatabaseTransaction {
  query<TRow = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: TRow[] }>;
  table?<TRow = Record<string, unknown>>(tableName: string): ModuleScopedTableAccess<TRow>;
}

export interface ModuleDatabaseAccess extends ModuleDatabaseTransaction {
  readonly tablePrefix: string;
  readonly ownedTables: string[];
  readonly trustLevel?: ModuleTrustLevel;
  readonly readAccess?: string[];
  table<TRow = Record<string, unknown>>(tableName: string): ModuleScopedTableAccess<TRow>;
  transaction<T>(fn: (tx: ModuleDatabaseTransaction) => Promise<T>): Promise<T>;
}

export interface ModuleServiceRegistryLike {
  register<T = unknown>(key: string, service: T): void;
  get<T = unknown>(key: string): T;
  has(key: string): boolean;
  list(): string[];
}

export interface ModuleContext<TRouter = unknown, TConfig = Record<string, unknown>> {
  readonly moduleName: string;
  readonly moduleVersion: string;
  readonly distribution: ModuleDistribution;
  readonly config: TConfig;
  readonly db: ModuleDatabaseAccess;
  readonly services: ModuleServiceRegistryLike;
  readonly coreServices: Record<string, unknown>;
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
  /** Register Drizzle tables owned by this module */
  registerTables(tables: Record<string, unknown>): void;
  /** Register defineLink cross-module links */
  registerLinks(links: ModuleLinkDefinition[]): void;
  /** Expose safe public configuration to storefronts via `GET /store/store` */
  registerPublicConfig(namespace: string, data: Record<string, unknown>): void;
  /** Register Admin UI navigation, routes, and widget metadata */
  registerAdminExtension(extension: ModuleAdminMetadata): void;
}

export interface ZayModule<TRouter = unknown, TConfig = Record<string, unknown>> {
  readonly manifest: ModuleManifest;
  readonly configSchema?: z.ZodType<TConfig, z.ZodTypeDef, unknown>;
  readonly database?: ModuleDatabaseDeclaration;
  readonly links?: ModuleLinkDefinition[];
  readonly permissions?: PermissionDefinition[];
  readonly roles?: RoleDefinition[];
  readonly admin?: ModuleAdminMetadata;
  register?(ctx: ModuleContext<TRouter, TConfig>): Promise<void> | void;
  onStart?(ctx: ModuleContext<TRouter, TConfig>): Promise<void> | void;
  onHealthCheck?(ctx: ModuleContext<TRouter, TConfig>): Promise<void> | void;
  onShutdown?(ctx: ModuleContext<TRouter, TConfig>): Promise<void> | void;
}

export interface ZayModuleDeclaration {
  /** Local path (e.g. `"./src/modules/member-voucher"`) or package name (e.g. `"@mgl/zay-module-wishlist"`). */
  resolve: string;
  /** Module options validated against `module.configSchema` (if provided). */
  options?: Record<string, unknown>;
}

export interface AnyZayModule<TRouter = unknown> {
  readonly manifest: ModuleManifest;
  readonly configSchema?: z.ZodType<unknown, z.ZodTypeDef, unknown>;
  readonly database?: ModuleDatabaseDeclaration;
  readonly links?: ModuleLinkDefinition[];
  readonly permissions?: PermissionDefinition[];
  readonly roles?: RoleDefinition[];
  readonly admin?: ModuleAdminMetadata;
  register?(ctx: ModuleContext<TRouter, never>): Promise<void> | void;
  onStart?(ctx: ModuleContext<TRouter, never>): Promise<void> | void;
  onHealthCheck?(ctx: ModuleContext<TRouter, never>): Promise<void> | void;
  onShutdown?(ctx: ModuleContext<TRouter, never>): Promise<void> | void;
}

export type ZayModuleEntry<TRouter = unknown> = AnyZayModule<TRouter> | ZayModuleDeclaration;

export interface LoadedModuleSummary {
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly author?: ModuleAuthor;
  readonly distribution: ModuleDistribution;
  readonly capabilities: string[];
  readonly dependencies: string[];
  readonly mountedStorePaths: string[];
  readonly mountedAdminPaths: string[];
  readonly tableNames: string[];
  readonly linkNames: string[];
  readonly permissions: string[];
  readonly migrationPlan: ModuleMigrationPlan;
  readonly admin?: ModuleAdminMetadata;
}
