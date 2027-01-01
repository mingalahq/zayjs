import { access, mkdir, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import {
  assertDirectoryWritable,
  type CliLogger,
  NonEmptyTargetDirectoryError,
  toCamelIdentifier,
  toPackageSlug,
  toPascalIdentifier,
  VALID_NPM_PACKAGE_NAME_REGEX,
} from "@zay/utils";
import { renderPluginFiles } from "./templates.js";

export type PluginCliLogger = CliLogger;

export interface CreatePluginOptions {
  /** Plugin package name, e.g. `zay-plugin-s3` or `@acme/zay-plugin-stripe`. */
  name: string;
  /** Output directory; defaults to the derived slug relative to the cwd. */
  targetDir?: string;
  /** Allow writing into an existing non-empty directory without deleting unrelated files. */
  force?: boolean;
  /** Optional file writer override for deterministic partial-failure rollback testing. */
  writeFileFn?: (path: string, content: string, encoding: "utf8") => Promise<void>;
}

export interface CreatePluginResult {
  targetDir: string;
  files: string[];
}

export interface ParsedPluginArgs {
  name?: string;
  targetDir?: string;
  force: boolean;
  help: boolean;
}

export { NonEmptyTargetDirectoryError };

export class InvalidPluginArgumentsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPluginArgumentsError";
  }
}

export function toSlug(name: string): string {
  return toPackageSlug(name, /^zay-plugin-/);
}

export function toPascal(slug: string): string {
  return toPascalIdentifier(slug, "Plugin");
}

export function toCamel(slug: string): string {
  return toCamelIdentifier(slug, "Plugin");
}

const KNOWN_FLAGS = new Set(["--force", "--help", "-h"]);

const USAGE = [
  "Usage: create-zay-plugin <plugin-name> [target-directory] [--force]",
  "Example: npx create-zay-plugin zay-plugin-s3",
  "Example (scoped): npx create-zay-plugin @acme/zay-plugin-stripe ./plugins/stripe",
  "Example (overwrite): npx create-zay-plugin zay-plugin-s3 --force",
].join("\n");

/** Parses raw CLI arguments without touching the filesystem. */
export function parsePluginArgs(argv: readonly string[]): ParsedPluginArgs {
  const flags = new Set<string>();
  const positional: string[] = [];

  for (const arg of argv) {
    if (arg.startsWith("-")) {
      if (!KNOWN_FLAGS.has(arg)) {
        throw new InvalidPluginArgumentsError(`Unknown flag "${arg}".`);
      }

      flags.add(arg);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length > 2) {
    throw new InvalidPluginArgumentsError(
      `Unexpected extra positional argument "${positional[2]}".`,
    );
  }

  return {
    name: positional[0],
    targetDir: positional[1],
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
    throw new InvalidPluginArgumentsError(
      `Generated file path "${relativePath}" escapes target directory "${targetDir}".`,
    );
  }

  return absolutePath;
}

async function rollbackGeneratedOutput(
  targetDir: string,
  targetDirExisted: boolean,
  newlyCreatedFiles: readonly string[],
): Promise<void> {
  if (!targetDirExisted) {
    try {
      await rm(targetDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup failure so the original write error is preserved
    }

    return;
  }

  for (const filePath of [...newlyCreatedFiles].reverse()) {
    try {
      await unlink(filePath);
    } catch {
      // Ignore individual unlink failures so all newly created files are attempted
    }
  }
}

async function assertTargetDirectoryWritable(targetDir: string, force: boolean): Promise<void> {
  return assertDirectoryWritable(
    targetDir,
    force,
    readdir,
    (dir) => new InvalidPluginArgumentsError(`Target path "${dir}" exists and is not a directory.`),
  );
}

/** Scaffolds a ZayJS infrastructure plugin package on disk with partial-failure rollback. */
export async function createPlugin(options: CreatePluginOptions): Promise<CreatePluginResult> {
  const trimmedName = options.name.trim();
  const slug = toSlug(trimmedName);

  if (!trimmedName || !VALID_NPM_PACKAGE_NAME_REGEX.test(trimmedName) || !slug) {
    throw new InvalidPluginArgumentsError(
      `Invalid plugin name "${options.name}". Provide a valid lowercase npm package name (e.g. "zay-plugin-s3" or "@acme/zay-plugin-stripe").`,
    );
  }

  const targetDir = resolve(options.targetDir ?? slug);

  await assertTargetDirectoryWritable(targetDir, Boolean(options.force));

  const targetDirExisted = await pathExists(targetDir);
  const files = renderPluginFiles({
    packageName: trimmedName,
    slug,
    pascalName: toPascal(slug),
    camelName: toCamel(slug),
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
    await rollbackGeneratedOutput(targetDir, targetDirExisted, newlyCreatedFiles);
    throw error;
  }

  return { targetDir, files: Object.keys(files).sort() };
}

/** Executes the `create-zay-plugin` CLI and returns its process exit code. */
export async function runPluginCli(
  argv: readonly string[],
  io: PluginCliLogger = console,
): Promise<number> {
  try {
    const args = parsePluginArgs(argv);

    if (args.help) {
      io.log(USAGE);
      return 0;
    }

    if (!args.name) {
      io.log(USAGE);
      return 1;
    }

    const result = await createPlugin({
      name: args.name,
      targetDir: args.targetDir,
      force: args.force,
    });

    io.log(`Created Zay plugin "${args.name}" at ${result.targetDir}`);
    io.log("Next steps:");
    io.log(`  cd ${result.targetDir}`);
    io.log("  pnpm install && pnpm test && pnpm build");

    return 0;
  } catch (error) {
    if (error instanceof InvalidPluginArgumentsError) {
      io.error(`[create-zay-plugin] ${error.message}\n\n${USAGE}`);
      return 1;
    }

    if (error instanceof NonEmptyTargetDirectoryError) {
      io.error(`[create-zay-plugin] ${error.message}`);
      return 1;
    }

    io.error("[create-zay-plugin] Failed:", error);

    return 1;
  }
}
