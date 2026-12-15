import type { LinkRegistry, RemoteQueryEngine } from "@zay/db/internal";
import type { CronSchedulerLike, RuntimeAdaptersRegistration, ZayPlugin } from "@zay/types";
import type { Hono } from "hono";
import type { InMemoryEventBus } from "#events/event-bus";
import type { ProviderRegistry } from "#providers/registry";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import type { WorkflowEngine } from "#workflow/engine";
import type { ExtensionLifecycleTracker, ExtensionResourceLedger } from "../lifecycle.js";
import type { ZayLogger } from "../logger.js";

export interface LoadedPluginSummary {
  name: string;
  version: string;
  description?: string;
  capabilities: string[];
  dependencies: string[];
  mountedStorePaths: string[];
  mountedAdminPaths: string[];
  tableNames: string[];
  linkNames: string[];
}

export interface PluginLoaderDeps {
  coreVersion?: string;
  storeApp: Hono<ZayHonoEnv>;
  adminApp: Hono<ZayHonoEnv>;
  providers: ProviderRegistry;
  workflows: WorkflowEngine;
  events: InMemoryEventBus;
  cron: CronSchedulerLike;
  rbac: RbacService;
  linkRegistry: LinkRegistry;
  remoteQuery: RemoteQueryEngine;
  mergedTables: Record<string, unknown>;
  publicPluginConfig: Record<string, Record<string, unknown>>;
  registerRuntimeAdapters?: (adapters: RuntimeAdaptersRegistration) => void;
  lifecycleTracker?: ExtensionLifecycleTracker;
  logger?: ZayLogger;
}

export interface ResolvedPluginEntry {
  plugin: ZayPlugin<Hono<ZayHonoEnv>>;
}

export interface ActivePluginRecord {
  plugin: ZayPlugin<Hono<ZayHonoEnv>>;
  summary: LoadedPluginSummary;
  ledger: ExtensionResourceLedger;
  teardownInvoked: boolean;
}
