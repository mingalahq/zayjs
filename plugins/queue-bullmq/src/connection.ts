import { Redis, type RedisOptions } from "ioredis";
import { defaultQueueLogger, type QueueLogger } from "./logger.js";

/** @deprecated Unused. Pass a Redis URL to `createRedisClient` / `queueBullMQPlugin` instead. */
export interface ZayRedisOptions {
  /** Redis connection URL (e.g. `redis://localhost:6379` or `rediss://...`). */
  url: string;
  /** Optional key prefix namespace (default: `"zay:"`). */
  keyPrefix?: string;
}

const SUPPORTED_PROTOCOLS = new Set(["redis:", "rediss:"]);

/**
 * Parses a Redis URL into BullMQ-compatible `ioredis` connection options.
 * Sets `maxRetriesPerRequest: null` as required by BullMQ workers.
 */
export function parseRedisConnectionOptions(redisUrl: string): RedisOptions {
  const trimmed = redisUrl.trim();

  if (!trimmed) {
    throw new Error('[@zay/queue-bullmq] "redisUrl" must be a non-empty Redis URL.');
  }

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      '[@zay/queue-bullmq] Invalid Redis URL (value redacted; expected "redis://" or "rediss://").',
    );
  }

  if (!SUPPORTED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(
      `[@zay/queue-bullmq] Unsupported Redis protocol "${parsed.protocol}". Expected "redis:" or "rediss:".`,
    );
  }

  let port = 6379;

  if (parsed.port) {
    const parsedPort = Number(parsed.port);

    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error(`[@zay/queue-bullmq] Invalid Redis port "${parsed.port}".`);
    }

    port = parsedPort;
  }

  let db = 0;
  const dbPath = parsed.pathname.replace(/^\//, "");

  if (dbPath) {
    const parsedDb = Number(dbPath);

    if (!Number.isInteger(parsedDb) || parsedDb < 0) {
      throw new Error(
        `[@zay/queue-bullmq] Invalid Redis database index "${dbPath}". Expected a non-negative integer.`,
      );
    }

    db = parsedDb;
  }

  const normalizedHost = parsed.hostname.replace(/^\[|\]$/g, "");
  const options: RedisOptions = {
    host: normalizedHost || "127.0.0.1",
    port,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };

  if (parsed.protocol === "rediss:") {
    options.tls = {};
  }

  return options;
}

/**
 * Creates a managed `ioredis` client for shared rate limiting, caching, and health checks.
 *
 * Unlike BullMQ connections (which require `maxRetriesPerRequest: null`), this client
 * fails queued commands after one retry so a Redis outage surfaces as errors instead of
 * requests waiting forever.
 */
export function createRedisClient(
  redisUrl: string,
  logger: QueueLogger = defaultQueueLogger,
): Redis {
  const client = new Redis({
    ...parseRedisConnectionOptions(redisUrl),
    maxRetriesPerRequest: 1,
  });

  client.on("error", (error) => {
    logger.error("[Redis] Failed to maintain Redis connection", { error });
  });

  return client;
}
