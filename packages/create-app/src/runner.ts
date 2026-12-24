import { access, mkdir, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import {
  assertDirectoryWritable,
  COUNTRY_PRESETS,
  CURRENCY_OPTIONS,
  type CliLogger,
  NonEmptyTargetDirectoryError,
  toPackageSlug,
  VALID_NPM_PACKAGE_NAME_REGEX,
} from "@zay/utils";
import { renderAppFiles } from "./templates.js";

export { NonEmptyTargetDirectoryError };
export type AppCliLogger = CliLogger;

const SUPPORTED_CURRENCIES = new Set(CURRENCY_OPTIONS.map((option) => option.value));
const VALID_COUNTRY_REGEX = /^[a-z]{2}$/;
const DEFAULT_CURRENCY = "usd";
const DEFAULT_PORT = 9000;

export interface CreateAppOptions {
  /** Store application package name, e.g. `my-store` or `@acme/store`. */
  name: string;
  /** Output directory; defaults to the derived slug relative to cwd. */
  targetDir?: string;
  /** Default ISO-4217 currency code from `@zay/utils` `CURRENCY_OPTIONS` (default: "usd"). */
  currency?: string;
  /** Default ISO-3166-1 alpha-2 country code (independent of currency; defaults from currency preset or "us"). */
  country?: string;
  /** Default HTTP listen port (default: 9000). */
  port?: number;
  /** Include `@zay/queue-bullmq` Redis worker configuration. */
  redis?: boolean;
  /** Allow writing into an existing non-empty directory without deleting unrelated files. */
  force?: boolean;
  /** Optional file writer override for testing partial-failure rollback. */
  writeFileFn?: (path: string, content: string, encoding: "utf8") => Promise<void>;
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

export function toSlug(name: string): string {
  return toPackageSlug(name);
}

export function toDisplayName(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function resolveDefaultCountryForCurrency(currency: string): string {
  for (const preset of Object.values(COUNTRY_PRESETS)) {
    if (preset.currencyCode === currency) {
      return preset.iso2;
    }
  }

  return "us";
}

function validateCurrency(rawCurrency: string | undefined): string {
  const currency = (rawCurrency ?? DEFAULT_CURRENCY).trim().toLowerCase();

  if (!SUPPORTED_CURRENCIES.has(currency)) {
    const supported = Array.from(SUPPORTED_CURRENCIES).join(", ");
    throw new InvalidAppArgumentsError(
      `Invalid currency "${rawCurrency ?? ""}". Supported codes: ${supported}.`,
    );
  }

  return currency;
}

function validateCountry(rawCountry: string | undefined, currency: string): string {
  if (rawCountry === undefined) {
    return resolveDefaultCountryForCurrency(currency);
  }

  const normalized = rawCountry.trim().toLowerCase();

  if (!VALID_COUNTRY_REGEX.test(normalized)) {
    throw new InvalidAppArgumentsError(
      `Invalid country "${rawCountry}". Expected a 2-letter ISO-3166-1 alpha-2 code (e.g. "us", "mm", "sg").`,
    );
  }

  return normalized;
}

function validatePort(rawPort: number | undefined): number {
  const port = rawPort ?? DEFAULT_PORT;

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new InvalidAppArgumentsError(
      `Invalid port "${String(rawPort)}". Expected an integer between 1 and 65535.`,
    );
  }

  return port;
}

const USAGE = [
  "Usage: create-zay-app <app-name> [target-directory] [options]",
  "",
  "Options:",
  "  --currency <code>   Default ISO-4217 currency code (default: usd)",
  "  --country <iso2>    Default ISO-3166-1 alpha-2 country code (optional, independent of currency)",
  "  --port <port>       Default HTTP listen port (default: 9000)",
  "  --redis             Include @zay/queue-bullmq Redis worker setup",
  "  --force             Overwrite generated files in a non-empty directory",
  "  -h, --help          Print usage help and exit",
  "",
  "Examples:",
  "  npx create-zay-app my-store",
  "  npx create-zay-app yangon-shop --currency mmk --country mm --port 9000 --redis",
].join("\n");

export interface ParsedAppArgs {
  name?: string;
  targetDir?: string;
  currency: string;
  country: string;
  port: number;
  redis: boolean;
  force: boolean;
  help: boolean;
}

/** Parses raw CLI arguments without touching the filesystem. */
export function parseAppArgs(argv: readonly string[]): ParsedAppArgs {
  const positional: string[] = [];
  let rawCurrency: string | undefined;
  let rawCountry: string | undefined;
  let port = DEFAULT_PORT;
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
        throw new InvalidAppArgumentsError('Flag "--currency" requires an ISO-4217 currency code.');
      }

      rawCurrency = next;
      i += 1;
    } else if (arg === "--country") {
      const next = argv[i + 1];

      if (!next || next.startsWith("-")) {
        throw new InvalidAppArgumentsError(
          'Flag "--country" requires a 2-letter ISO2 country code.',
        );
      }

      rawCountry = next;
      i += 1;
    } else if (arg === "--port") {
      const next = argv[i + 1];

      if (!next || next.startsWith("-")) {
        throw new InvalidAppArgumentsError('Flag "--port" requires a numeric port value.');
      }

      const parsedPort = Number(next);
      port = validatePort(parsedPort);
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

  const currency = validateCurrency(rawCurrency);
  const country = validateCountry(rawCountry, currency);

  return {
    name: positional[0],
    targetDir: positional[1],
    currency,
    country,
    port,
    redis,
    force,
    help,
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
    throw new InvalidAppArgumentsError(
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
    (dir) => new InvalidAppArgumentsError(`Target path "${dir}" exists and is not a directory.`),
  );
}

/** Scaffolds a standalone ZayJS store application on disk with partial-failure cleanup. */
export async function createApp(options: CreateAppOptions): Promise<CreateAppResult> {
  const trimmedName = options.name.trim();
  const slug = toSlug(trimmedName);

  if (!trimmedName || !VALID_NPM_PACKAGE_NAME_REGEX.test(trimmedName) || !slug) {
    throw new InvalidAppArgumentsError(
      `Invalid app name "${options.name}". Provide a valid lowercase npm package name (e.g. "my-store").`,
    );
  }

  const currency = validateCurrency(options.currency);
  const country = validateCountry(options.country, currency);
  const port = validatePort(options.port);
  const targetDir = resolve(options.targetDir ?? slug);

  await assertTargetDirectoryWritable(targetDir, Boolean(options.force));

  const targetDirExisted = await pathExists(targetDir);
  const files = renderAppFiles({
    packageName: trimmedName,
    slug,
    displayName: toDisplayName(slug),
    currency,
    country,
    port,
    redis: Boolean(options.redis),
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

  return { targetDir, files: Object.keys(files).sort() };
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
      country: args.country,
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

    io.error(
      `[create-zay-app] Unexpected error: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}
