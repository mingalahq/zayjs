import type { ZayDbClient } from "@zay/db";
import type { LinkRegistry, RemoteQueryEngine } from "@zay/db/internal";
import type {
  CronSchedulerLike,
  LoadedModuleSummary,
  ModuleAdminMetadata,
  ModuleContext,
  ZayModule,
} from "@zay/module-sdk";
import type { Hono } from "hono";
import type { DurableEventBus } from "#events/durable-event-bus";
import type { ProviderRegistry } from "#providers/registry";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import type { WorkflowEngine } from "#workflow/engine";
import type { ExtensionLifecycleTracker, ExtensionResourceLedger } from "../lifecycle.js";
import type { ZayLogger } from "../logger.js";
import type { ModuleRegistry } from "../module-registry.js";
import type { ModuleServiceRegistry } from "../module-resolver.js";

export type ModuleLifecycleStatus =
  | "registered"
  | "starting"
  | "started"
  | "stopping"
  | "stopped"
  | "failed";

export interface ModuleLoaderDeps {
  coreVersion?: string;
  sdkVersion?: string;
  baseDir?: string;
  dbClient?: ZayDbClient<Record<string, unknown>>;
  logger?: ZayLogger;
  storeApp: Hono<ZayHonoEnv>;
  adminApp: Hono<ZayHonoEnv>;
  providers: ProviderRegistry;
  workflows: WorkflowEngine;
  events: DurableEventBus;
  cron: CronSchedulerLike;
  rbac: RbacService;
  linkRegistry: LinkRegistry;
  remoteQuery: RemoteQueryEngine;
  coreServices: Record<string, unknown>;
  mergedTables: Record<string, unknown>;
  publicPluginConfig: Record<string, Record<string, unknown>>;
  moduleRegistry: ModuleRegistry;
  moduleServices: ModuleServiceRegistry;
  adminExtensions: ModuleAdminMetadata[];
  lifecycleTracker?: ExtensionLifecycleTracker;
}

export interface ResolvedModuleEntry {
  module: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>;
  rawOptions: Record<string, unknown>;
  validatedConfig: Record<string, unknown>;
}

export interface ActiveModuleRecord {
  module: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>;
  ctx: ModuleContext<Hono<ZayHonoEnv>, Record<string, unknown>>;
  summary: LoadedModuleSummary;
  ledger: ExtensionResourceLedger;
  status: ModuleLifecycleStatus;
  shutdownInvoked: boolean;
}
