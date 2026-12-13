import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { renderPluginFiles } from "./templates.js";

export interface CreatePluginOptions {
  /** Plugin package name, e.g. `zay-plugin-s3` or `@acme/zay-plugin-stripe`. */
  name: string;
  /** Output directory; defaults to the derived slug relative to the cwd. */
  targetDir?: string;
  /** Allow writing into an existing non-empty directory. */
  force?: boolean;
}

export interface CreatePluginResult {
  targetDir: string;
  files: string[];
}

export class InvalidPluginArgumentsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPluginArgumentsError";
  }
}

export class NonEmptyTargetDirectoryError extends Error {
  readonly targetDir: string;

  constructor(targetDir: string) {
    super(
      `Target directory "${targetDir}" already exists and is not empty. ` +
        "Choose an empty directory or re-run with --force to overwrite generated files.",
    );
    this.name = "NonEmptyTargetDirectoryError";
    this.targetDir = targetDir;
  }
}

export function toSlug(name: string): string {
  const unscoped = name.includes("/") ? (name.split("/")[1] ?? name) : name;
  return unscoped
    .replace(/^zay-plugin-/, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function toPascal(slug: string): string {
  const joined = slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

  if (!joined) {
    return "Custom";
  }

  return /^[0-9]/.test(joined) ? `Plugin${joined}` : joined;
}

export function toCamel(slug: string): string {
  const pascal = toPascal(slug);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

const KNOWN_FLAGS = new Set(["--force", "--help", "-h"]);
const VALID_PACKAGE_NAME_REGEX = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

const USAGE = [
  "Usage: create-zay-plugin <plugin-name> [target-directory] [--force]",
  "Example: npx create-zay-plugin zay-plugin-loyalty",
  "Example (overwrite): npx create-zay-plugin zay-plugin-loyalty --force",
].join("\n");

export interface ParsedPluginArgs {
  name?: string;
  targetDir?: string;
  force: boolean;
  help: boolean;
}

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

async function assertTargetDirectoryWritable(targetDir: string, force: boolean): Promise<void> {
  try {
    const entries = await readdir(targetDir);

    if (!force && entries.length > 0) {
      throw new NonEmptyTargetDirectoryError(targetDir);
    }
  } catch (error) {
    if (error instanceof NonEmptyTargetDirectoryError) {
      throw error;
    }

    const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;

    if (code === "ENOENT") {
      return;
    }

    if (code === "ENOTDIR") {
      throw new InvalidPluginArgumentsError(
        `Target path "${targetDir}" exists and is not a directory.`,
      );
    }

    throw error;
  }
}

/** Scaffolds a ZayJS infrastructure plugin package on disk. */
export async function createPlugin(options: CreatePluginOptions): Promise<CreatePluginResult> {
  const trimmedName = options.name.trim();
  const slug = toSlug(trimmedName);

  if (!trimmedName || !VALID_PACKAGE_NAME_REGEX.test(trimmedName) || !slug) {
    throw new InvalidPluginArgumentsError(
      `Invalid plugin name "${options.name}". Provide a valid lowercase npm package name (e.g. "zay-plugin-s3" or "@acme/zay-plugin-stripe").`,
    );
  }

  const targetDir = resolve(options.targetDir ?? slug);

  await assertTargetDirectoryWritable(targetDir, Boolean(options.force));

  const files = renderPluginFiles({
    packageName: trimmedName,
    slug,
    pascalName: toPascal(slug),
    camelName: toCamel(slug),
  });

  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = join(targetDir, relativePath);
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, content, "utf8");
  }

  return { targetDir, files: Object.keys(files).sort() };
}

export interface PluginCliLogger {
  log: (message: string) => void;
  error: (message: string, ...args: unknown[]) => void;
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
    io.log("  pnpm install && pnpm build");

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
