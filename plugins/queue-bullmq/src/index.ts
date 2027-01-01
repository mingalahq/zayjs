import { definePlugin, type ZayPlugin } from "@zay/types";
import type { Redis } from "ioredis";
import { RedisCacheStore } from "./cache-store.js";
import { createRedisClient } from "./connection.js";
import { BullMQCronAdapter } from "./cron-adapter.js";
import { defaultQueueLogger, type QueueLogger } from "./logger.js";
import { BullMQOutboxQueue } from "./outbox-queue.js";
import { RedisRateLimitStore } from "./rate-limit-store.js";
import { withTimeout } from "./timeout.js";

export * from "./cache-store.js";
export * from "./connection.js";
export * from "./cron-adapter.js";
export * from "./outbox-queue.js";
export * from "./rate-limit-store.js";

export interface QueueBullMQPluginOptions {
  /** Redis connection URL (e.g. `redis://localhost:6379` or `rediss://...`). */
  redisUrl?: string;
  /** Optional BullMQ and Redis key prefix (default: `"zay"`). */
  prefix?: string;
  /** Max webhook retry attempts (default: `5`). */
  attempts?: number;
  /** Initial exponential backoff delay in ms (default: `2000`). */
  backoffDelayMs?: number;
  /** Webhook worker concurrency (default: `10`). */
  concurrency?: number;
  /** Cron worker concurrency (default: `5`). */
  cronConcurrency?: number;
  /** Optional structured logger (defaults to console). */
  logger?: QueueLogger;
}

function assertPositiveInteger(name: string, value: number | undefined): void {
  if (value === undefined) {
    return;
  }

  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`[@zay/queue-bullmq] "${name}" must be a positive integer, received ${value}.`);
  }
}

function logCloseWarning(logger: QueueLogger, resource: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);

  logger.warn(`[@zay/queue-bullmq] Non-critical error while closing ${resource}: ${message}`);
}

/**
 * Official Redis + BullMQ horizontal scale plugin for ZayJS.
 *
 * Swaps core's single-node local adapters for distributed BullMQ queues,
 * repeatable cron schedulers, atomic Redis rate limiting, and Redis caching.
 */
export function queueBullMQPlugin(options: QueueBullMQPluginOptions = {}): ZayPlugin {
  const redisUrl = options?.redisUrl?.trim();
  const logger = options.logger ?? defaultQueueLogger;

  assertPositiveInteger("attempts", options.attempts);
  assertPositiveInteger("backoffDelayMs", options.backoffDelayMs);
  assertPositiveInteger("concurrency", options.concurrency);
  assertPositiveInteger("cronConcurrency", options.cronConcurrency);

  let redis: Redis | null = null;
  let outboxQueue: BullMQOutboxQueue | null = null;
  let cronAdapter: BullMQCronAdapter | null = null;
  let disposePromise: Promise<void> | null = null;

  const closeResource = async (label: string, closeFn: () => Promise<unknown>): Promise<void> => {
    try {
      await closeFn();
    } catch (error) {
      logCloseWarning(logger, label, error);
    }
  };

  const disposeResources = (): Promise<void> => {
    if (disposePromise) {
      return disposePromise;
    }

    const currentCron = cronAdapter;
    const currentOutbox = outboxQueue;
    const currentRedis = redis;

    cronAdapter = null;
    outboxQueue = null;
    redis = null;

    disposePromise = (async () => {
      if (currentCron) {
        await closeResource("cronAdapter", () => currentCron.close());
      }

      if (currentOutbox) {
        await closeResource("outboxQueue", () => currentOutbox.close());
      }

      if (currentRedis) {
        await closeResource("redis client", () => currentRedis.quit());
      }
    })();

    return disposePromise;
  };

  return definePlugin({
    name: "@zay/queue-bullmq",
    version: "0.1.0",
    description:
      "Redis + BullMQ horizontal scale plugin for webhooks, cron, rate limits, and cache",
    compatibility: { core: ">=0.1.0 <1.0.0" },
    capabilities: ["queue", "cron", "rate-limit", "cache"],
    async setup(ctx) {
      disposePromise = null;

      if (!redisUrl) {
        logger.info(
          "[@zay/queue-bullmq] REDIS_URL not set; skipping BullMQ plugin and using local single-node adapters.",
        );
        return;
      }

      const prefix = options.prefix?.trim() || "zay";

      try {
        const client = createRedisClient(redisUrl, logger);
        redis = client;

        const outbox = new BullMQOutboxQueue({
          redisUrl,
          prefix,
          attempts: options.attempts,
          backoffDelayMs: options.backoffDelayMs,
          concurrency: options.concurrency,
          logger,
        });
        outboxQueue = outbox;

        const cron = new BullMQCronAdapter({
          redisUrl,
          prefix,
          concurrency: options.cronConcurrency,
          logger,
        });
        cronAdapter = cron;

        const rateLimitStore = new RedisRateLimitStore(client, prefix);
        // Dedicated cache namespace: `clear()` must never touch BullMQ or rate-limit keys.
        const cacheStore = new RedisCacheStore(client, `${prefix}:cache:`);

        ctx.registerRuntimeAdapters({
          mode: "bullmq",
          outboxQueue: outbox,
          cronAdapter: cron,
          rateLimitStore,
          cacheStore,
          healthCheck: async () => {
            await withTimeout(client.ping(), "health ping");
          },
          shutdown: disposeResources,
        });
      } catch (err) {
        await disposeResources();
        throw err;
      }
    },
    teardown: disposeResources,
  });
}

export default queueBullMQPlugin;
