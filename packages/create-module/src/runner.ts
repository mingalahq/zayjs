import { access, mkdir, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { ModuleDistribution } from "@zay/types";
import {
  assertDirectoryWritable,
  type CliLogger,
  NonEmptyTargetDirectoryError,
  toCamelIdentifier,
  toPackageSlug,
  toPascalIdentifier,
  VALID_NPM_PACKAGE_NAME_REGEX,
} from "@zay/utils";
import { renderModuleFiles } from "./templates.js";

export type ModuleCliLogger = CliLogger;

export interface CreateModuleOptions {
  /** Module name, e.g. `restaurant` or `@acme/zay-module-loyalty`. */
  name: string;
  /** Output directory; defaults to the derived slug relative to the cwd. */
  targetDir?: string;
  distribution?: ModuleDistribution;
  /** Allow writing into an existing non-empty directory without deleting unrelated files. */
  force?: boolean;
  /** Optional file writer override for deterministic partial-failure rollback testing. */
  writeFileFn?: (path: string, content: string, encoding: "utf8") => Promise<void>;
}

export interface CreateModuleResult {
  targetDir: string;
  distribution: ModuleDistribution;
  files: string[];
}

export interface ParsedModuleArgs {
  name?: string;
  targetDir?: string;
  distribution: ModuleDistribution;
  force: boolean;
  help: boolean;
}

export { NonEmptyTargetDirectoryError };

export class InvalidModuleArgumentsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidModuleArgumentsError";
  }
}

export function toSlug(name: string): string {
  return toPackageSlug(name, /^zay-module-/);
}

export function toPascal(slug: string): string {
  return toPascalIdentifier(slug, "Mod");
}

export function toCamel(slug: string): string {
  return toCamelIdentifier(slug, "Mod");
}

const KNOWN_FLAGS = new Set(["--public", "--private", "--force", "--help", "-h"]);

const USAGE = [
  "Usage: create-zay-module <module-name> [target-directory] [--public|--private] [--force]",
  "Example (private local): npx create-zay-module restaurant ./src/modules/restaurant",
  "Example (public package): npx create-zay-module @acme/zay-module-loyalty --public",
  "Example (overwrite): npx create-zay-module restaurant --force",
].join("\n");

/** Parses raw CLI arguments without touching the filesystem. */
export function parseModuleArgs(argv: readonly string[]): ParsedModuleArgs {
  const flags = new Set<string>();
  const positional: string[] = [];

  for (const arg of argv) {
    if (arg.startsWith("-")) {
      if (!KNOWN_FLAGS.has(arg)) {
        throw new InvalidModuleArgumentsError(`Unknown flag "${arg}".`);
      }

      flags.add(arg);
    } else {
      positional.push(arg);
    }
  }

  if (flags.has("--public") && flags.has("--private")) {
    throw new InvalidModuleArgumentsError("Cannot specify both --public and --private.");
  }

  if (positional.length > 2) {
    throw new InvalidModuleArgumentsError(
      `Unexpected extra positional argument "${positional[2]}".`,
    );
  }

  return {
    name: positional[0],
    targetDir: positional[1],
    distribution: flags.has("--public") ? "public" : "private",
    force: flags.has("--force"),
    help: flags.has("--help") || flags.has("-h"),
  };
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function resolveSafeOutputPath(targetDir: string, relativePath: string): string {
  const absolutePath = resolve(targetDir, relativePath);

  if (!absolutePath.startsWith(`${targetDir}${sep}`)) {
    throw new InvalidModuleArgumentsError(
      `Generated file path "${relativePath}" escapes target directory "${targetDir}".`,
    );
  }

  return absolutePath;
}

async function assertTargetDirectoryWritable(targetDir: string, force: boolean): Promise<void> {
  return assertDirectoryWritable(
    targetDir,
    force,
    readdir,
    (dir) => new InvalidModuleArgumentsError(`Target path "${dir}" exists and is not a directory.`),
  );
}

/** Scaffolds a ZayJS custom business module on disk with partial-failure cleanup. */
export async function createModule(options: CreateModuleOptions): Promise<CreateModuleResult> {
  const trimmedName = options.name.trim();
  const slug = toSlug(trimmedName);

  if (!trimmedName || !VALID_NPM_PACKAGE_NAME_REGEX.test(trimmedName) || !slug) {
    throw new InvalidModuleArgumentsError(
      `Invalid module name "${options.name}". Provide a valid lowercase npm package name (e.g. "restaurant" or "@acme/zay-module-loyalty").`,
    );
  }

  const distribution = options.distribution ?? "private";
  const targetDir = resolve(options.targetDir ?? slug);

  await assertTargetDirectoryWritable(targetDir, Boolean(options.force));

  const targetDirExisted = await pathExists(targetDir);
  const files = renderModuleFiles({
    packageName: trimmedName,
    slug,
    snake: slug.replace(/-/g, "_"),
    pascalName: toPascal(slug),
    camelName: toCamel(slug),
    distribution,
  });

  const writer = options.writeFileFn ?? writeFile;
  const newlyCreatedFiles: string[] = [];

  try {
    for (const [relativePath, content] of Object.entries(files)) {
      const absolutePath = resolveSafeOutputPath(targetDir, relativePath);
      const existedBefore = await pathExists(absolutePath);

      await mkdir(dirname(absolutePath), { recursive: true });
      await writer(absolutePath, content, "utf8");

      if (!existedBefore) {
        newlyCreatedFiles.push(absolutePath);
      }
    }
  } catch (error) {
    // Roll back only newly created files/dirs; never delete pre-existing user files
    if (!targetDirExisted) {
      await rm(targetDir, { recursive: true, force: true }).catch(() => {});
    } else {
      for (const filePath of [...newlyCreatedFiles].reverse()) {
        await unlink(filePath).catch(() => {});
      }
    }

    throw error;
  }

  return { targetDir, distribution, files: Object.keys(files).sort() };
}

/** Executes the `create-zay-module` CLI and returns its process exit code. */
export async function runModuleCli(
  argv: readonly string[],
  io: ModuleCliLogger = console,
): Promise<number> {
  try {
    const args = parseModuleArgs(argv);

    if (args.help) {
      io.log(USAGE);
      return 0;
    }

    if (!args.name) {
      io.log(USAGE);
      return 1;
    }

    const result = await createModule({
      name: args.name,
      targetDir: args.targetDir,
      distribution: args.distribution,
      force: args.force,
    });

    io.log(`Created ZayJS ${result.distribution} module "${args.name}" at ${result.targetDir}`);
    io.log("Next steps:");
    io.log(`  cd ${result.targetDir}`);
    io.log("  pnpm install && pnpm test && pnpm build");

    return 0;
  } catch (error) {
    if (error instanceof InvalidModuleArgumentsError) {
      io.error(`[create-zay-module] ${error.message}\n\n${USAGE}`);
      return 1;
    }

    if (error instanceof NonEmptyTargetDirectoryError) {
      io.error(`[create-zay-module] ${error.message}`);
      return 1;
    }

    io.error("[create-zay-module] Failed:", error);

    return 1;
  }
}
