import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { renderAppFiles } from "./templates.js";

export interface CreateAppOptions {
  /** Store application package name, e.g. `my-store` or `@acme/store`. */
  name: string;
  /** Output directory; defaults to the derived slug relative to cwd. */
  targetDir?: string;
  /** Default ISO-4217 currency code (lowercase 3-letter, default: "usd"). */
  currency?: string;
  /** Default HTTP listen port (default: 9000). */
  port?: number;
  /** Include `@zay/queue-bullmq` Redis worker configuration. */
  redis?: boolean;
  /** Allow writing into an existing non-empty directory. */
  force?: boolean;
}

export interface CreateAppResult {
  targetDir: string;
  files: string[];
}

export class InvalidAppArgumentsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidAppArgumentsError";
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
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function toDisplayName(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const VALID_PACKAGE_NAME_REGEX = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const VALID_CURRENCY_REGEX = /^[a-z]{3}$/;

const USAGE = [
  "Usage: create-zay-app <app-name> [target-directory] [options]",
  "",
  "Options:",
  "  --currency <code>   Default 3-letter ISO currency code (default: usd)",
  "  --port <port>       Default HTTP listen port (default: 9000)",
  "  --redis             Include @zay/queue-bullmq Redis worker setup",
  "  --force             Overwrite generated files in a non-empty directory",
  "  -h, --help          Print usage help and exit",
  "",
  "Examples:",
  "  npx create-zay-app my-store",
  "  npx create-zay-app yangon-shop --currency mmk --port 9000 --redis",
].join("\n");

export interface ParsedAppArgs {
  name?: string;
  targetDir?: string;
  currency: string;
  port: number;
  redis: boolean;
  force: boolean;
  help: boolean;
}

/** Parses raw CLI arguments without touching the filesystem. */
export function parseAppArgs(argv: readonly string[]): ParsedAppArgs {
  const positional: string[] = [];
  let currency = "usd";
  let port = 9000;
  let redis = false;
  let force = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;

    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--force") {
      force = true;
    } else if (arg === "--redis") {
      redis = true;
    } else if (arg === "--currency") {
      const next = argv[i + 1];

      if (!next || next.startsWith("-")) {
        throw new InvalidAppArgumentsError('Flag "--currency" requires a 3-letter currency code.');
      }

      currency = next.trim().toLowerCase();
      i += 1;
    } else if (arg === "--port") {
      const next = argv[i + 1];

      if (!next || next.startsWith("-")) {
        throw new InvalidAppArgumentsError('Flag "--port" requires a numeric port value.');
      }

      const parsedPort = Number(next);

      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        throw new InvalidAppArgumentsError(
          `Invalid port "${next}". Expected an integer between 1 and 65535.`,
        );
      }

      port = parsedPort;
      i += 1;
    } else if (arg.startsWith("-")) {
      throw new InvalidAppArgumentsError(`Unknown flag "${arg}".`);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length > 2) {
    throw new InvalidAppArgumentsError(`Unexpected extra positional argument "${positional[2]}".`);
  }

  if (!VALID_CURRENCY_REGEX.test(currency)) {
    throw new InvalidAppArgumentsError(
      `Invalid currency "${currency}". Expected a 3-letter ISO-4217 code (e.g. "usd", "mmk").`,
    );
  }

  return {
    name: positional[0],
    targetDir: positional[1],
    currency,
    port,
    redis,
    force,
    help,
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
      throw new InvalidAppArgumentsError(
        `Target path "${targetDir}" exists and is not a directory.`,
      );
    }

    throw error;
  }
}

/** Scaffolds a standalone ZayJS store application on disk. */
export async function createApp(options: CreateAppOptions): Promise<CreateAppResult> {
  const trimmedName = options.name.trim();
  const slug = toSlug(trimmedName);

  if (!trimmedName || !VALID_PACKAGE_NAME_REGEX.test(trimmedName) || !slug) {
    throw new InvalidAppArgumentsError(
      `Invalid app name "${options.name}". Provide a valid lowercase npm package name (e.g. "my-store").`,
    );
  }

  const currency = (options.currency ?? "usd").trim().toLowerCase();

  if (!VALID_CURRENCY_REGEX.test(currency)) {
    throw new InvalidAppArgumentsError(
      `Invalid currency "${options.currency}". Expected a 3-letter ISO-4217 code (e.g. "usd", "mmk").`,
    );
  }

  const port = options.port ?? 9000;

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new InvalidAppArgumentsError(
      `Invalid port "${String(options.port)}". Expected an integer between 1 and 65535.`,
    );
  }

  const targetDir = resolve(options.targetDir ?? slug);

  await assertTargetDirectoryWritable(targetDir, Boolean(options.force));

  const files = renderAppFiles({
    packageName: trimmedName,
    slug,
    displayName: toDisplayName(slug),
    currency,
    port,
    redis: Boolean(options.redis),
  });

  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = join(targetDir, relativePath);
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, content, "utf8");
  }

  return { targetDir, files: Object.keys(files).sort() };
}

export interface AppCliLogger {
  log: (message: string) => void;
  error: (message: string, ...args: unknown[]) => void;
}

/** Executes the `create-zay-app` CLI and returns its process exit code. */
export async function runAppCli(
  argv: readonly string[],
  io: AppCliLogger = console,
): Promise<number> {
  try {
    const args = parseAppArgs(argv);

    if (args.help) {
      io.log(USAGE);
      return 0;
    }

    if (!args.name) {
      io.log(USAGE);
      return 1;
    }

    const result = await createApp({
      name: args.name,
      targetDir: args.targetDir,
      currency: args.currency,
      port: args.port,
      redis: args.redis,
      force: args.force,
    });

    io.log(`Created ZayJS store "${args.name}" at ${result.targetDir}`);
    io.log("");
    io.log("Next steps:");
    io.log(`  cd ${result.targetDir}`);
    io.log("  cp .env.example .env");
    io.log("  pnpm install");
    io.log("  pnpm db:migrate && pnpm db:seed");
    io.log("  pnpm dev");

    return 0;
  } catch (error) {
    if (error instanceof InvalidAppArgumentsError) {
      io.error(`[create-zay-app] ${error.message}\n\n${USAGE}`);
      return 1;
    }

    if (error instanceof NonEmptyTargetDirectoryError) {
      io.error(`[create-zay-app] ${error.message}`);
      return 1;
    }

    io.error("[create-zay-app] Failed:", error);

    return 1;
  }
}
