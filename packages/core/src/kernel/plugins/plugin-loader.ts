import {
  type ZayPlugin,
  type ZayPluginDeclaration,
  type ZayPluginEntry,
  zayPluginMetadataSchema,
} from "@zay/types";
import { satisfiesSemverRange } from "@zay/utils";
import type { Hono } from "hono";
import type { ZayHonoEnv } from "#rbac/middleware";
import { getDiagnosticMessage } from "../diagnostics.js";
import { importPackageFromWorkspace, sortByManifestDependencies } from "../loader-utils.js";
import { type ZayLogger, zayLogger } from "../logger.js";
import { ModuleRouteDispatcher } from "../modules/module-route-dispatcher.js";
import { ZAY_KERNEL_VERSION } from "../version.js";
import { teardownAllPlugins, teardownPluginRecord } from "./plugin-lifecycle.js";
import { registerPlugin } from "./plugin-registration.js";
import type {
  ActivePluginRecord,
  LoadedPluginSummary,
  PluginLoaderDeps,
  ResolvedPluginEntry,
} from "./types.js";

function isPluginDeclaration(entry: ZayPluginEntry): entry is ZayPluginDeclaration {
  return (
    typeof entry === "object" &&
    entry !== null &&
    "resolve" in entry &&
    typeof (entry as { resolve?: unknown }).resolve === "string"
  );
}

function isZayPluginObject(value: unknown): value is ZayPlugin<Hono<ZayHonoEnv>> {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    "setup" in value &&
    typeof (value as { setup?: unknown }).setup === "function"
  );
}

async function resolvePluginDeclaration(
  declaration: ZayPluginDeclaration,
): Promise<ZayPlugin<Hono<ZayHonoEnv>>> {
  const specifier = declaration.resolve.trim();

  if (!specifier) {
    throw new Error("Plugin declaration `resolve` specifier cannot be empty");
  }

  let loadedModule: Record<string, unknown>;

  try {
    loadedModule = await importPackageFromWorkspace(specifier);
  } catch (err) {
    const reason = getDiagnosticMessage(err);
    throw new Error(`Failed to resolve Zay plugin "${specifier}": ${reason}`);
  }

  const exportedPlugin = loadedModule.default ?? loadedModule.plugin ?? loadedModule.createPlugin;

  if (typeof exportedPlugin === "function") {
    const resolved = await (exportedPlugin as (opts?: Record<string, unknown>) => unknown)(
      declaration.options ?? {},
    );

    if (isZayPluginObject(resolved)) {
      return resolved;
    }
  } else if (isZayPluginObject(exportedPlugin)) {
    return exportedPlugin;
  }

  throw new Error(
    `Module "${specifier}" does not export a valid Zay plugin or default plugin factory`,
  );
}

export class PluginLoader {
  private readonly loaded = new Map<string, ActivePluginRecord>();
  private readonly summaries: LoadedPluginSummary[] = [];
  private readonly dispatcher: ModuleRouteDispatcher;
  private readonly logger: ZayLogger;

  constructor(private readonly deps: PluginLoaderDeps) {
    this.logger = deps.logger ?? zayLogger;
    this.dispatcher = new ModuleRouteDispatcher(deps.storeApp, deps.adminApp);
  }

  private validatePluginContract(plugin: ZayPlugin<Hono<ZayHonoEnv>>): void {
    zayPluginMetadataSchema.parse({
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      compatibility: plugin.compatibility,
      dependencies: plugin.dependencies,
      optionalDependencies: plugin.optionalDependencies,
      capabilities: plugin.capabilities,
    });

    const coreVersion = this.deps.coreVersion ?? ZAY_KERNEL_VERSION;

    if (
      plugin.compatibility?.core &&
      !satisfiesSemverRange(coreVersion, plugin.compatibility.core)
    ) {
      throw new Error(
        `Plugin "${plugin.name}" (${plugin.version}) requires @zay/core matching "${plugin.compatibility.core}", running "${coreVersion}"`,
      );
    }
  }

  private async resolveEntries(plugins: ZayPluginEntry[]): Promise<ResolvedPluginEntry[]> {
    const resolvedEntries: ResolvedPluginEntry[] = [];

    for (const entry of plugins) {
      const resolved = isPluginDeclaration(entry)
        ? await resolvePluginDeclaration(entry)
        : (entry as ZayPlugin<Hono<ZayHonoEnv>>);

      this.validatePluginContract(resolved);
      resolvedEntries.push({ plugin: resolved });
    }

    return resolvedEntries;
  }

  async loadAll(plugins: ZayPluginEntry[]): Promise<LoadedPluginSummary[]> {
    const resolvedEntries = await this.resolveEntries(plugins);
    const alreadyLoadedVersions = new Map<string, string>();

    for (const [name, record] of this.loaded.entries()) {
      alreadyLoadedVersions.set(name, record.plugin.version);
    }

    const ordered = sortByManifestDependencies({
      kindLabel: "plugin",
      entries: resolvedEntries,
      alreadyLoadedVersions,
      getName: (entry) => entry.plugin.name,
      getVersion: (entry) => entry.plugin.version,
      getDependencies: (entry) => entry.plugin.dependencies,
      getOptionalDependencies: (entry) => entry.plugin.optionalDependencies,
    });

    const batchLoaded: string[] = [];

    try {
      for (const entry of ordered) {
        await this.loadOne(entry.plugin);
        batchLoaded.push(entry.plugin.name);
      }
    } catch (err) {
      // Roll back any plugins loaded earlier in this batch in reverse order
      for (let i = batchLoaded.length - 1; i >= 0; i--) {
        const name = batchLoaded[i]!;
        const record = this.loaded.get(name);

        if (record) {
          await teardownPluginRecord(record, this.loaded, this.summaries, this.deps, this.logger, {
            context: "rollback",
          });
        }
      }

      throw err;
    }

    return this.list();
  }

  async loadOne(plugin: ZayPlugin<Hono<ZayHonoEnv>>): Promise<LoadedPluginSummary> {
    this.validatePluginContract(plugin);

    return registerPlugin({
      plugin,
      deps: this.deps,
      logger: this.logger,
      dispatcher: this.dispatcher,
      loaded: this.loaded,
      summaries: this.summaries,
    });
  }

  list(): LoadedPluginSummary[] {
    return [...this.summaries];
  }

  async teardownAll(): Promise<void> {
    await teardownAllPlugins(this.loaded, this.summaries, this.deps, this.logger);
  }
}
