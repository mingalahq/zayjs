import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { satisfiesSemverRange } from "@zay/utils";

/**
 * Shared resolution, normalization, and dependency-sorting utilities used by both
 * `ModuleLoader` and `PluginLoader`.
 */
export type DependencySpec = string[] | Record<string, string>;

/**
 * Normalizes a sub-router base path to a canonical leading-slash form (e.g. `"/loyalty"` or `"/"`).
 */
export function normalizeRoutePath(basePath: string): string {
  const trimmed = basePath.trim().replace(/^\/+|\/+$/g, "");
  return trimmed.length > 0 ? `/${trimmed}` : "/";
}

/**
 * Normalizes array or record dependency declarations into a `{ [name]: semverRange }` map.
 */
export function normalizeDependencies(dependencies?: DependencySpec): Record<string, string> {
  if (!dependencies) {
    return {};
  }

  if (Array.isArray(dependencies)) {
    const normalized: Record<string, string> = {};

    for (const dependencyName of dependencies) {
      normalized[dependencyName] = "*";
    }

    return normalized;
  }

  return { ...dependencies };
}

/**
 * Resolves and dynamically imports an npm/workspace package by checking candidate
 * `package.json` roots before falling back to Node's native module resolution.
 */
export async function importPackageFromWorkspace(
  specifier: string,
  baseDir?: string,
): Promise<Record<string, unknown>> {
  const pkgCandidates = Array.from(
    new Set([
      ...(baseDir ? [resolve(baseDir, "package.json")] : []),
      resolve(process.cwd(), "package.json"),
      resolve(process.cwd(), "../../package.json"),
    ]),
  );

  for (const pkgPath of pkgCandidates) {
    if (!existsSync(pkgPath)) {
      continue;
    }

    try {
      const workspaceRequire = createRequire(pkgPath);
      const resolvedPath = workspaceRequire.resolve(specifier);

      return (await import(/* @vite-ignore */ pathToFileURL(resolvedPath).href)) as Record<
        string,
        unknown
      >;
    } catch {
      // Expected when specifier is not resolvable from this candidate root
    }
  }

  return (await import(specifier)) as Record<string, unknown>;
}

export interface DependencySortableOptions<TEntry> {
  kindLabel: "module" | "plugin";
  entries: readonly TEntry[];
  alreadyLoadedVersions: ReadonlyMap<string, string>;
  getName(entry: TEntry): string;
  getVersion(entry: TEntry): string;
  getDependencies(entry: TEntry): DependencySpec | undefined;
  getOptionalDependencies(entry: TEntry): readonly string[] | undefined;
}

/**
 * Validates uniqueness, SemVer dependency compatibility, and acyclicity, then
 * returns entries sorted in topological initialization order.
 */
export function sortByManifestDependencies<TEntry>(
  options: DependencySortableOptions<TEntry>,
): TEntry[] {
  const {
    kindLabel,
    entries,
    alreadyLoadedVersions,
    getName,
    getVersion,
    getDependencies,
    getOptionalDependencies,
  } = options;
  const labelCap = kindLabel === "module" ? "Module" : "Plugin";

  const batchByName = new Map<string, TEntry>();

  for (const entry of entries) {
    const name = getName(entry);

    if (batchByName.has(name) || alreadyLoadedVersions.has(name)) {
      throw new Error(`Duplicate Zay ${kindLabel} detected: "${name}"`);
    }

    batchByName.set(name, entry);
  }

  const availableVersions = new Map<string, string>(alreadyLoadedVersions);

  for (const [name, entry] of batchByName.entries()) {
    availableVersions.set(name, getVersion(entry));
  }

  for (const entry of entries) {
    const name = getName(entry);
    const reqDeps = normalizeDependencies(getDependencies(entry));

    for (const [depName, range] of Object.entries(reqDeps)) {
      const actualVersion = availableVersions.get(depName);

      if (actualVersion === undefined) {
        throw new Error(
          `${labelCap} "${name}" requires missing ${kindLabel} dependency "${depName}"`,
        );
      }

      if (range !== "*" && !satisfiesSemverRange(actualVersion, range)) {
        throw new Error(
          `${labelCap} "${name}" requires dependency "${depName}" (${range}), found "${actualVersion}"`,
        );
      }
    }
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const stack: string[] = [];
  const ordered: TEntry[] = [];

  const visit = (entry: TEntry): void => {
    const name = getName(entry);

    if (visited.has(name)) {
      return;
    }

    if (visiting.has(name)) {
      const cycleStart = stack.indexOf(name);
      const cycle = [...stack.slice(cycleStart), name];

      throw new Error(`Circular ${kindLabel} dependency detected: ${cycle.join(" -> ")}`);
    }

    visiting.add(name);
    stack.push(name);

    const depNames = [
      ...Object.keys(normalizeDependencies(getDependencies(entry))),
      ...(getOptionalDependencies(entry) ?? []),
    ];

    for (const depName of depNames) {
      const batchDep = batchByName.get(depName);

      if (batchDep) {
        visit(batchDep);
      }
    }

    stack.pop();
    visiting.delete(name);
    visited.add(name);
    ordered.push(entry);
  };

  for (const entry of entries) {
    visit(entry);
  }

  return ordered;
}
