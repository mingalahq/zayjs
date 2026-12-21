import {
  type LoadedModuleSummary,
  validateModuleConfig,
  validateModuleManifest,
  ZAY_MODULE_SDK_VERSION,
  type ZayModule,
  type ZayModuleEntry,
} from "@zay/module-sdk";
import { satisfiesSemverRange } from "@zay/utils";
import type { Hono } from "hono";
import type { ZayHonoEnv } from "#rbac/middleware";
import { sortByManifestDependencies } from "../loader-utils.js";
import { type ZayLogger, zayLogger } from "../logger.js";
import { isModuleDeclaration, resolveModuleDeclaration } from "../module-resolver.js";
import { ZAY_KERNEL_VERSION } from "../version.js";
import {
  healthCheckModules,
  startAllModules,
  teardownAllModules,
  teardownModuleRecord,
} from "./module-lifecycle.js";
import { registerModule } from "./module-registration.js";
import { ModuleRouteDispatcher } from "./module-route-dispatcher.js";
import type {
  ActiveModuleRecord,
  ModuleLifecycleStatus,
  ModuleLoaderDeps,
  ResolvedModuleEntry,
} from "./types.js";

export class ModuleLoader {
  private readonly loaded = new Map<string, ActiveModuleRecord>();
  private readonly dispatcher: ModuleRouteDispatcher;
  private readonly logger: ZayLogger;
  private started = false;

  constructor(private readonly deps: ModuleLoaderDeps) {
    this.logger = deps.logger ?? zayLogger;
    this.dispatcher = new ModuleRouteDispatcher(deps.storeApp, deps.adminApp);
  }

  private validateCompatibility(mod: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>): void {
    const coreVersion = this.deps.coreVersion ?? ZAY_KERNEL_VERSION;

    if (
      mod.manifest.compatibility?.core &&
      !satisfiesSemverRange(coreVersion, mod.manifest.compatibility.core)
    ) {
      throw new Error(
        `Module "${mod.manifest.name}" (${mod.manifest.version}) requires @zay/core matching "${mod.manifest.compatibility.core}", running "${coreVersion}"`,
      );
    }

    const sdkVersion = this.deps.sdkVersion ?? ZAY_MODULE_SDK_VERSION;

    if (
      mod.manifest.compatibility?.sdk &&
      !satisfiesSemverRange(sdkVersion, mod.manifest.compatibility.sdk)
    ) {
      throw new Error(
        `Module "${mod.manifest.name}" (${mod.manifest.version}) requires @zay/module-sdk matching "${mod.manifest.compatibility.sdk}", running "${sdkVersion}"`,
      );
    }
  }

  private async resolveEntries(entries: ZayModuleEntry[]): Promise<ResolvedModuleEntry[]> {
    const baseDir = this.deps.baseDir ?? process.cwd();
    const resolvedList: ResolvedModuleEntry[] = [];

    for (const entry of entries) {
      const moduleDefinition = isModuleDeclaration(entry)
        ? await resolveModuleDeclaration(entry, baseDir)
        : (entry as ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>);

      const normalizedManifest = validateModuleManifest(moduleDefinition.manifest);
      const normalizedModule: ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>> = {
        ...moduleDefinition,
        manifest: normalizedManifest,
      };

      this.validateCompatibility(normalizedModule);

      const rawOptions = isModuleDeclaration(entry) ? (entry.options ?? {}) : {};
      const validatedConfig = validateModuleConfig(
        normalizedModule.configSchema,
        rawOptions,
        normalizedManifest.name,
      );

      resolvedList.push({
        module: normalizedModule,
        rawOptions,
        validatedConfig,
      });
    }

    return resolvedList;
  }

  async loadAll(entries: ZayModuleEntry[]): Promise<LoadedModuleSummary[]> {
    if (entries.length === 0) {
      return this.list();
    }

    this.dispatcher.attach();

    const resolved = await this.resolveEntries(entries);
    const alreadyLoadedVersions = new Map<string, string>();

    for (const [name, rec] of this.loaded.entries()) {
      alreadyLoadedVersions.set(name, rec.module.manifest.version);
    }

    const ordered = sortByManifestDependencies({
      kindLabel: "module",
      entries: resolved,
      alreadyLoadedVersions,
      getName: (item) => item.module.manifest.name,
      getVersion: (item) => item.module.manifest.version,
      getDependencies: (item) => item.module.manifest.dependencies,
      getOptionalDependencies: (item) => item.module.manifest.optionalDependencies,
    });

    const batchLoadedNames: string[] = [];

    try {
      for (const item of ordered) {
        await registerModule({
          item,
          deps: this.deps,
          logger: this.logger,
          dispatcher: this.dispatcher,
          loaded: this.loaded,
        });
        batchLoadedNames.push(item.module.manifest.name);
      }

      return this.list();
    } catch (err) {
      for (const name of [...batchLoadedNames].reverse()) {
        await teardownModuleRecord(name, this.loaded, this.deps, this.logger);
      }

      throw err;
    }
  }

  async startAll(options?: { shouldAbort?: () => boolean }): Promise<void> {
    if (this.started) {
      return;
    }

    await startAllModules(this.loaded, this.deps, this.logger, options);
    this.started = true;
  }

  async healthCheckAll(): Promise<void> {
    await healthCheckModules(this.loaded);
  }

  async teardownAll(): Promise<void> {
    await teardownAllModules(this.loaded, this.deps, this.logger);
    this.started = false;
  }

  getModuleStatus(name: string): ModuleLifecycleStatus | undefined {
    return this.loaded.get(name)?.status;
  }

  list(): LoadedModuleSummary[] {
    return this.deps.moduleRegistry.list();
  }
}
