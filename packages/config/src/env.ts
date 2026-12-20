import {
  buildOriginUrl,
  DEFAULTS,
  getDefaultCorsOrigins,
  getDefaultTrustedOrigins,
} from "./defaults.js";
import { normalizeOrigin, parseOriginList } from "./origins.js";

export type NodeEnv = "development" | "production" | "test";
export type WorkerMode = "all" | "web" | "worker";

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
  nodeEnv: NodeEnv;
  isProduction: boolean;
  isDevelopment: boolean;
  isTest: boolean;
  port: number;
  adminPort: number;
  storefrontPort: number;
  databaseUrl: string;
  migrationDatabaseUrl?: string;
  dbPoolMax?: number;
  redisUrl?: string;
  workerMode: WorkerMode;
  persistence: "postgres";
  storageDir: string;
  authBaseUrl: string;
  hasExplicitAuthUrl: boolean;
  authSecret: string;
  corsOrigins: string[];
  trustedOrigins: string[];
  allowLanOrigins: boolean;
  allowProdSeed: boolean;
  trustProxy: boolean | number;
}

function parsePort(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();

  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }

  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }

  return fallback;
}

function parseTrustProxy(value: string | undefined): boolean | number {
  if (value === undefined || value === "") {
    return false;
  }

  const normalized = value.trim().toLowerCase();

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

  return false;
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

/**
 * Parses and normalizes server/CLI environment variables with centralized defaults.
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

  const databaseUrl = rawEnv.DATABASE_URL?.trim() || DEFAULTS.databaseUrl;
  const migrationDatabaseUrl = rawEnv.MIGRATION_DATABASE_URL?.trim() || undefined;
  const rawPoolMax = rawEnv.DB_POOL_MAX?.trim();
  const parsedPoolMax = rawPoolMax ? Number(rawPoolMax) : undefined;
  const dbPoolMax =
    parsedPoolMax !== undefined && Number.isInteger(parsedPoolMax) && parsedPoolMax > 0
      ? parsedPoolMax
      : undefined;

  if (isProduction && !rawEnv.DATABASE_URL?.trim()) {
    throw new ConfigValidationError(
      "[zay:config] DATABASE_URL must be explicitly set in production.",
      "DATABASE_URL",
    );
  }

  const redisUrl = rawEnv.REDIS_URL?.trim() || undefined;
  const workerMode = parseWorkerMode(rawEnv.WORKER_MODE);
  const persistence = "postgres" as const;
  const storageDir = rawEnv.STORAGE_DIR?.trim() || DEFAULTS.storageDir;

  const normalizedAuthUrl = rawEnv.AUTH_URL ? normalizeOrigin(rawEnv.AUTH_URL) : "";
  const authBaseUrl = normalizedAuthUrl || buildOriginUrl(port);
  const authSecret = rawEnv.AUTH_SECRET?.trim() || DEFAULTS.authSecret;

  if (
    isProduction &&
    (!rawEnv.AUTH_SECRET?.trim() || authSecret === DEFAULTS.authSecret || authSecret.length < 32)
  ) {
    throw new ConfigValidationError(
      "[zay:config] AUTH_SECRET must be set to a strong secret (>= 32 chars) in production.",
      "AUTH_SECRET",
    );
  }

  const extraOrigins = parseOriginList(rawEnv.CORS_ORIGINS);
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

  const allowLanOrigins = parseBoolean(rawEnv.ALLOW_LAN_ORIGINS, !isProduction);
  const allowProdSeed = parseBoolean(rawEnv.ZAY_ALLOW_PROD_SEED, false);
  const trustProxy = parseTrustProxy(rawEnv.TRUST_PROXY);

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
    hasExplicitAuthUrl: Boolean(normalizedAuthUrl),
    authSecret,
    corsOrigins,
    trustedOrigins,
    allowLanOrigins,
    allowProdSeed,
    trustProxy,
  };
}
