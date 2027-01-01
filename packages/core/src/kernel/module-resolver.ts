import { existsSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadProxyEnv } from "@zay/config";
import type {
  ModuleServiceRegistryLike,
  ZayModule,
  ZayModuleDeclaration,
  ZayModuleEntry,
} from "@zay/module-sdk";
import type { Hono } from "hono";
import type { ZayHonoEnv } from "../rbac/middleware.js";
import { getDiagnosticMessage } from "./diagnostics.js";
import { importPackageFromWorkspace } from "./loader-utils.js";

export class ModuleResolutionError extends Error {
  readonly code = "MODULE_RESOLUTION_ERROR";

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ModuleResolutionError";
  }
}

export class ModuleServiceRegistry implements ModuleServiceRegistryLike {
  private readonly services = new Map<string, unknown>();

  register<T = unknown>(key: string, service: T): void {
    const normalized = key.trim();

    if (!normalized) {
      throw new ModuleResolutionError("Module service key cannot be empty");
    }

    if (this.services.has(normalized)) {
      throw new ModuleResolutionError(`Duplicate module service key "${normalized}"`);
    }

    this.services.set(normalized, service);
  }

  unregister(key: string): void {
    this.services.delete(key);
  }

  get<T = unknown>(key: string): T {
    if (!this.services.has(key)) {
      throw new ModuleResolutionError(`Module service "${key}" is not registered`);
    }

    return this.services.get(key) as T;
  }

  has(key: string): boolean {
    return this.services.has(key);
  }

  list(): string[] {
    return Array.from(this.services.keys());
  }
}

export function isModuleDeclaration(entry: ZayModuleEntry): entry is ZayModuleDeclaration {
  return (
    typeof entry === "object" &&
    entry !== null &&
    "resolve" in entry &&
    typeof (entry as { resolve?: unknown }).resolve === "string"
  );
}

export function isZayModuleObject(
  value: unknown,
): value is ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>> {
  return (
    typeof value === "object" &&
    value !== null &&
    "manifest" in value &&
    typeof (value as { manifest?: unknown }).manifest === "object" &&
    (value as { manifest?: unknown }).manifest !== null
  );
}

function isLocalPathSpecifier(specifier: string): boolean {
  return (
    specifier.startsWith("./") ||
    specifier.startsWith("../") ||
    specifier.startsWith("file://") ||
    specifier.startsWith("data:") ||
    isAbsolute(specifier)
  );
}

function assertPathWithinBaseDir(candidatePath: string, baseDir: string, specifier: string): void {
  const realBase = existsSync(baseDir) ? realpathSync(baseDir) : resolve(baseDir);
  const realCandidate = existsSync(candidatePath)
    ? realpathSync(candidatePath)
    : resolve(candidatePath);

  if (realCandidate !== realBase && !realCandidate.startsWith(`${realBase}/`)) {
    throw new ModuleResolutionError(
      `Local module specifier "${specifier}" resolves outside the allowed workspace baseDir`,
    );
  }
}

async function tryLoadCandidateFile(
  candidatePath: string,
  localRequire: NodeRequire,
): Promise<{ loaded?: Record<string, unknown>; error?: unknown }> {
  try {
    return {
      loaded: (await import(/* @vite-ignore */ candidatePath)) as Record<string, unknown>,
    };
  } catch (err) {
    try {
      return {
        loaded: (await import(/* @vite-ignore */ pathToFileURL(candidatePath).href)) as Record<
          string,
          unknown
        >,
      };
    } catch {
      try {
        return { loaded: localRequire(candidatePath) as Record<string, unknown> };
      } catch (requireError) {
        return { error: requireError ?? err };
      }
    }
  }
}

async function importLocalModule(
  specifier: string,
  baseDir: string,
): Promise<Record<string, unknown>> {
  if (specifier.startsWith("file://") || specifier.startsWith("data:")) {
    throw new ModuleResolutionError(
      `Unsupported module specifier protocol in "${specifier}". Use a workspace-relative path or npm package name.`,
    );
  }

  const absBase = isAbsolute(specifier) ? resolve(specifier) : resolve(baseDir, specifier);
  assertPathWithinBaseDir(absBase, baseDir, specifier);
  const isProd = loadProxyEnv().isProduction;
  const jsCandidates = [
    absBase,
    resolve(absBase, "dist/index.js"),
    `${absBase}.js`,
    `${absBase}.mjs`,
    `${absBase}.cjs`,
    resolve(absBase, "index.js"),
    resolve(absBase, "index.mjs"),
  ];
  const tsCandidates = [
    `${absBase}.ts`,
    resolve(absBase, "index.ts"),
    resolve(absBase, "src/index.ts"),
  ];
  const candidates = isProd ? jsCandidates : [...jsCandidates, ...tsCandidates];

  const localRequire = createRequire(import.meta.url);
  let sawTsOnlyError: unknown = null;

  for (const candidatePath of candidates) {
    if (!existsSync(candidatePath) || !statSync(candidatePath).isFile()) {
      continue;
    }

    assertPathWithinBaseDir(candidatePath, baseDir, specifier);
    const attempt = await tryLoadCandidateFile(candidatePath, localRequire);

    if (attempt.loaded) {
      return attempt.loaded;
    }

    if (candidatePath.endsWith(".ts")) {
      sawTsOnlyError = attempt.error;
    }
  }

  if (isProd && tsCandidates.some((c) => existsSync(c) && statSync(c).isFile())) {
    throw new ModuleResolutionError(
      `Local module "${specifier}" only has TypeScript source files and cannot be loaded when NODE_ENV=production. Build it to dist/index.js first.`,
    );
  }

  if (sawTsOnlyError) {
    const reason = getDiagnosticMessage(sawTsOnlyError);
    throw new ModuleResolutionError(
      `Local TypeScript module "${specifier}" could not be executed in the current Node runtime. Build it to dist/index.js for production or run with a TypeScript loader (tsx). Cause: ${reason}`,
    );
  }

  return (await import(/* @vite-ignore */ pathToFileURL(absBase).href)) as Record<string, unknown>;
}

export async function resolveModuleDeclaration(
  declaration: ZayModuleDeclaration,
  baseDir: string,
): Promise<ZayModule<Hono<ZayHonoEnv>, Record<string, unknown>>> {
  const specifier = declaration.resolve.trim();

  if (!specifier) {
    throw new ModuleResolutionError("Module declaration `resolve` specifier cannot be empty");
  }

  let loadedModule: Record<string, unknown>;

  try {
    loadedModule = isLocalPathSpecifier(specifier)
      ? await importLocalModule(specifier, baseDir)
      : await importPackageFromWorkspace(specifier, baseDir);
  } catch (err) {
    const reason = getDiagnosticMessage(err);
    throw new ModuleResolutionError(`Failed to resolve Zay module "${specifier}": ${reason}`, {
      cause: err,
    });
  }

  const exportedModule = loadedModule.default ?? loadedModule.module ?? loadedModule.createModule;

  if (typeof exportedModule === "function") {
    const resolved = await (exportedModule as (opts?: Record<string, unknown>) => unknown)(
      declaration.options ?? {},
    );

    if (isZayModuleObject(resolved)) {
      return resolved;
    }
  } else if (isZayModuleObject(exportedModule)) {
    return exportedModule;
  }

  throw new ModuleResolutionError(
    `Module "${specifier}" does not export a valid ZayModule or module factory`,
  );
}
