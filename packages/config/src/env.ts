import {
  buildOriginUrl,
  DEFAULTS,
  getDefaultCorsOrigins,
  getDefaultTrustedOrigins,
} from "./defaults.js";
import { normalizeOrigin, parseOriginList } from "./origins.js";

export type NodeEnv = "development" | "production" | "test";
export type WorkerMode = "all" | "web" | "worker";

const POSTGRES_PROTOCOLS = ["postgres:", "postgresql:"] as const;
const REDIS_PROTOCOLS = ["redis:", "rediss:"] as const;

export class ConfigValidationError extends Error {
  readonly code = "CONFIG_VALIDATION_ERROR" as const;
  readonly variable?: string;

  constructor(message: string, variable?: string) {
    super(message);
    this.name = "ConfigValidationError";
    this.variable = variable;
  }
}

export interface EnvConfig {
  readonly nodeEnv: NodeEnv;
  readonly isProduction: boolean;
  readonly isDevelopment: boolean;
  readonly isTest: boolean;
  readonly port: number;
  readonly adminPort: number;
  readonly storefrontPort: number;
  readonly databaseUrl: string;
  readonly migrationDatabaseUrl?: string;
  readonly dbPoolMax?: number;
  readonly redisUrl?: string;
  readonly workerMode: WorkerMode;
  readonly persistence: "postgres";
  readonly storageDir: string;
  readonly authBaseUrl: string;
  readonly hasExplicitAuthUrl: boolean;
  readonly authSecret: string;
  readonly corsOrigins: readonly string[];
  readonly trustedOrigins: readonly string[];
  readonly allowLanOrigins: boolean;
  readonly allowProdSeed: boolean;
  readonly trustProxy: boolean | number | "loopback";
}

function parsePort(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean, variable: string): boolean {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();

  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }

  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }

  throw new ConfigValidationError(
    `[zay:config] Invalid boolean value for ${variable}. Expected "true", "false", "1", "0", "yes", or "no".`,
    variable,
  );
}

function parseTrustProxy(
  value: string | undefined,
  isProduction: boolean,
): boolean | number | "loopback" {
  if (value === undefined || value.trim() === "") {
    return isProduction ? "loopback" : false;
  }

  const normalized = value.trim().toLowerCase();

  if (normalized === "loopback" || normalized === "private") {
    return "loopback";
  }

  if (normalized === "true" || normalized === "yes") {
    return true;
  }

  if (normalized === "false" || normalized === "no" || normalized === "0") {
    return false;
  }

  const hops = Number(normalized);

  if (Number.isInteger(hops) && hops > 0) {
    return hops;
  }

  if (isProduction) {
    throw new ConfigValidationError(
      '[zay:config] Invalid TRUST_PROXY value in production. Expected "true", "false", "loopback", or a positive integer hop count.',
      "TRUST_PROXY",
    );
  }

  return false;
}

function parsePositiveInt(value: string | undefined, variable: string): number | undefined {
  const trimmed = value?.trim();

  if (!trimmed) {
    return undefined;
  }

  const parsed = Number(trimmed);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ConfigValidationError(
      `[zay:config] Invalid ${variable}. Expected a positive integer.`,
      variable,
    );
  }

  return parsed;
}

function assertValidUrlProtocol(
  rawValue: string,
  variable: string,
  allowedProtocols: readonly string[],
): string {
  let parsed: URL;

  try {
    parsed = new URL(rawValue);
  } catch {
    throw new ConfigValidationError(
      `[zay:config] ${variable} must be a valid URL (${allowedProtocols.join(" or ")}).`,
      variable,
    );
  }

  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new ConfigValidationError(
      `[zay:config] ${variable} must use ${allowedProtocols.join(" or ")} protocol.`,
      variable,
    );
  }

  return rawValue;
}

function parseNodeEnv(value: string | undefined): NodeEnv {
  const normalized = value?.trim().toLowerCase();

  if (!normalized || normalized === "development") {
    return "development";
  }

  if (normalized === "production" || normalized === "test") {
    return normalized;
  }

  throw new ConfigValidationError(
    `[zay:config] Invalid NODE_ENV "${value}". Expected "development", "production", or "test".`,
    "NODE_ENV",
  );
}

function parseWorkerMode(value: string | undefined): WorkerMode {
  const normalized = value?.trim().toLowerCase();

  if (normalized === "web" || normalized === "worker") {
    return normalized;
  }

  return "all";
}

function parseConfiguredCorsOrigins(
  rawCorsOrigins: string | undefined,
  isProduction: boolean,
): string[] {
  if (!rawCorsOrigins?.trim()) {
    return [];
  }

  if (isProduction) {
    for (const part of rawCorsOrigins.split(",")) {
      const trimmed = part.trim();

      if (trimmed && !normalizeOrigin(trimmed)) {
        throw new ConfigValidationError(
          "[zay:config] CORS_ORIGINS contains an invalid origin in production. Expected comma-separated http(s) origins without paths, queries, or credentials.",
          "CORS_ORIGINS",
        );
      }
    }
  }

  return parseOriginList(rawCorsOrigins);
}

function resolveAuthConfig(
  rawEnv: Record<string, string | undefined>,
  port: number,
  isProduction: boolean,
): { authBaseUrl: string; hasExplicitAuthUrl: boolean; authSecret: string } {
  const explicitAuthUrl = rawEnv.AUTH_URL?.trim();
  let normalizedAuthUrl = "";

  if (explicitAuthUrl) {
    normalizedAuthUrl = normalizeOrigin(explicitAuthUrl);

    if (!normalizedAuthUrl) {
      throw new ConfigValidationError(
        "[zay:config] AUTH_URL must be a valid http(s) origin without path, query, or credentials.",
        "AUTH_URL",
      );
    }
  }

  const authBaseUrl = normalizedAuthUrl || buildOriginUrl(port);
  const explicitAuthSecret = rawEnv.AUTH_SECRET?.trim();
  const authSecret = explicitAuthSecret || DEFAULTS.authSecret;

  if (
    isProduction &&
    (!explicitAuthSecret || authSecret === DEFAULTS.authSecret || authSecret.length < 32)
  ) {
    throw new ConfigValidationError(
      "[zay:config] AUTH_SECRET must be set to a strong secret (>= 32 chars) in production.",
      "AUTH_SECRET",
    );
  }

  return { authBaseUrl, hasExplicitAuthUrl: Boolean(normalizedAuthUrl), authSecret };
}

/**
 * Parses and normalizes server/CLI environment variables with centralized defaults
 * and production security validation.
 */
export function loadEnv(
  rawEnv: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
): EnvConfig {
  const nodeEnv = parseNodeEnv(rawEnv.NODE_ENV);
  const isTest = nodeEnv === "test";
  const isProduction = nodeEnv === "production";
  const isDevelopment = !isProduction && !isTest;

  const port = parsePort(rawEnv.PORT, DEFAULTS.serverPort);
  const adminPort = parsePort(rawEnv.ADMIN_PORT, DEFAULTS.adminPort);
  const storefrontPort = parsePort(rawEnv.STOREFRONT_PORT, DEFAULTS.storefrontPort);

  const explicitDatabaseUrl = rawEnv.DATABASE_URL?.trim();

  if (isProduction && !explicitDatabaseUrl) {
    throw new ConfigValidationError(
      "[zay:config] DATABASE_URL must be explicitly set in production.",
      "DATABASE_URL",
    );
  }

  const databaseUrl = explicitDatabaseUrl
    ? assertValidUrlProtocol(explicitDatabaseUrl, "DATABASE_URL", POSTGRES_PROTOCOLS)
    : DEFAULTS.databaseUrl;

  const explicitMigrationUrl = rawEnv.MIGRATION_DATABASE_URL?.trim();
  const migrationDatabaseUrl = explicitMigrationUrl
    ? assertValidUrlProtocol(explicitMigrationUrl, "MIGRATION_DATABASE_URL", POSTGRES_PROTOCOLS)
    : undefined;

  const dbPoolMax = parsePositiveInt(rawEnv.DB_POOL_MAX, "DB_POOL_MAX");

  const explicitRedisUrl = rawEnv.REDIS_URL?.trim();
  const redisUrl = explicitRedisUrl
    ? assertValidUrlProtocol(explicitRedisUrl, "REDIS_URL", REDIS_PROTOCOLS)
    : undefined;

  const workerMode = parseWorkerMode(rawEnv.WORKER_MODE);
  const persistence = "postgres" as const;
  const storageDir = rawEnv.STORAGE_DIR?.trim() || DEFAULTS.storageDir;
  const { authBaseUrl, hasExplicitAuthUrl, authSecret } = resolveAuthConfig(
    rawEnv,
    port,
    isProduction,
  );

  const extraOrigins = parseConfiguredCorsOrigins(rawEnv.CORS_ORIGINS, isProduction);
  let corsOrigins: string[];

  if (extraOrigins.length > 0) {
    corsOrigins = extraOrigins;
  } else if (isProduction) {
    corsOrigins = [];
  } else {
    corsOrigins = getDefaultCorsOrigins({ adminPort, storefrontPort });
  }

  const defaultTrusted =
    !isProduction && extraOrigins.length === 0
      ? getDefaultTrustedOrigins({
          adminPort,
          storefrontPort,
          serverPort: port,
        })
      : [];
  const trustedOrigins = Array.from(new Set([...corsOrigins, authBaseUrl, ...defaultTrusted]));

  const allowLanOrigins = parseBoolean(
    rawEnv.ALLOW_LAN_ORIGINS,
    !isProduction,
    "ALLOW_LAN_ORIGINS",
  );
  const allowProdSeed = parseBoolean(rawEnv.ZAY_ALLOW_PROD_SEED, false, "ZAY_ALLOW_PROD_SEED");
  const trustProxy = parseTrustProxy(rawEnv.TRUST_PROXY, isProduction);

  return {
    nodeEnv,
    isProduction,
    isDevelopment,
    isTest,
    port,
    adminPort,
    storefrontPort,
    databaseUrl,
    migrationDatabaseUrl,
    dbPoolMax,
    redisUrl,
    workerMode,
    persistence,
    storageDir,
    authBaseUrl,
    hasExplicitAuthUrl,
    authSecret,
    corsOrigins,
    trustedOrigins,
    allowLanOrigins,
    allowProdSeed,
    trustProxy,
  };
}
