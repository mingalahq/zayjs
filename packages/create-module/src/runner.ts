import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { renderModuleFiles } from "./templates.js";

export type ModuleDistribution = "private" | "public";

export interface CreateModuleOptions {
  /** Module name, e.g. `restaurant` or `@acme/zay-module-loyalty`. */
  name: string;
  /** Output directory; defaults to the derived slug relative to the cwd. */
  targetDir?: string;
  distribution?: ModuleDistribution;
  /** Allow writing into an existing non-empty directory. */
  force?: boolean;
}

export interface CreateModuleResult {
  targetDir: string;
  distribution: ModuleDistribution;
  files: string[];
}

export class InvalidModuleArgumentsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidModuleArgumentsError";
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
    .replace(/^zay-module-/, "")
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

  return /^[0-9]/.test(joined) ? `Mod${joined}` : joined;
}

export function toCamel(slug: string): string {
  const pascal = toPascal(slug);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

const KNOWN_FLAGS = new Set(["--public", "--private", "--force", "--help", "-h"]);
const VALID_PACKAGE_NAME_REGEX = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

const USAGE = [
  "Usage: create-zay-module <module-name> [target-directory] [--public|--private] [--force]",
  "Example (private local): npx create-zay-module restaurant ./src/modules/restaurant",
  "Example (public package): npx create-zay-module @acme/zay-module-loyalty --public",
  "Example (overwrite): npx create-zay-module restaurant --force",
].join("\n");

export interface ParsedModuleArgs {
  name?: string;
  targetDir?: string;
  distribution: ModuleDistribution;
  force: boolean;
  help: boolean;
}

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
      throw new InvalidModuleArgumentsError(
        `Target path "${targetDir}" exists and is not a directory.`,
      );
    }

    throw error;
  }
}

/** Scaffolds a ZayJS custom business module on disk. */
export async function createModule(options: CreateModuleOptions): Promise<CreateModuleResult> {
  const trimmedName = options.name.trim();
  const slug = toSlug(trimmedName);

  if (!trimmedName || !VALID_PACKAGE_NAME_REGEX.test(trimmedName) || !slug) {
    throw new InvalidModuleArgumentsError(
      `Invalid module name "${options.name}". Provide a valid lowercase npm package name (e.g. "restaurant" or "@acme/zay-module-loyalty").`,
    );
  }

  const distribution = options.distribution ?? "private";
  const targetDir = resolve(options.targetDir ?? slug);

  await assertTargetDirectoryWritable(targetDir, Boolean(options.force));

  const files = renderModuleFiles({
    packageName: trimmedName,
    slug,
    snake: slug.replace(/-/g, "_"),
    pascalName: toPascal(slug),
    camelName: toCamel(slug),
    distribution,
  });

  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = join(targetDir, relativePath);
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, content, "utf8");
  }

  return { targetDir, distribution, files: Object.keys(files).sort() };
}

export interface ModuleCliLogger {
  log: (message: string) => void;
  error: (message: string, ...args: unknown[]) => void;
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
