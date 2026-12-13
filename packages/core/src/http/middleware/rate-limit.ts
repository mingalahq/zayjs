import { respond } from "@zay/module-sdk";
import { type RateLimitConsumeResult, type RateLimitStore, ZAY_ERROR_CODES } from "@zay/types";
import { getErrorMessage } from "@zay/utils";
import type { MiddlewareHandler } from "hono";
import { defaultLogger, type ZayLogger } from "#kernel/logger";
import type { ZayHonoEnv } from "#rbac/middleware";

export type { RateLimitConsumeResult, RateLimitStore };

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  keyPrefix?: string;
  /** Active rate-limit store or lazy resolver (allows plugins to swap in Redis). */
  store?: RateLimitStore | (() => RateLimitStore);
  logger?: ZayLogger;
}

/**
 * Lightweight single-node in-memory rate-limit store.
 * Swap for `@zay/queue-bullmq`'s `RedisRateLimitStore` in multi-replica deployments.
 */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  consume(key: string, windowMs: number): RateLimitConsumeResult {
    const now = Date.now();
    let bucket = this.buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }

    bucket.count += 1;

    if (this.buckets.size > 10_000) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.resetAt <= now) {
          this.buckets.delete(k);
        }
      }
    }

    return { count: bucket.count, resetAt: bucket.resetAt };
  }
}

export function createRateLimitMiddleware(
  options: RateLimitOptions = {},
): MiddlewareHandler<ZayHonoEnv> {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 120;
  const keyPrefix = options.keyPrefix ?? "rl";
  const defaultStore = new InMemoryRateLimitStore();
  const logger = options.logger ?? defaultLogger;

  return async (c, next) => {
    const now = Date.now();
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    const clientIp = forwarded || c.req.header("x-real-ip")?.trim() || "local";
    const key = `${keyPrefix}:${clientIp}`;

    const activeStore =
      typeof options.store === "function" ? options.store() : (options.store ?? defaultStore);

    let result: RateLimitConsumeResult;

    try {
      result = await activeStore.consume(key, windowMs, maxRequests);
    } catch (err) {
      const errorMessage = getErrorMessage(err);
      logger.warn("[zay:rate-limit] Store error (failing open):", errorMessage);
      await next();

      return;
    }

    const remaining = Math.max(0, maxRequests - result.count);
    const resetSeconds = Math.max(1, Math.ceil((result.resetAt - now) / 1000));

    c.header("X-RateLimit-Limit", String(maxRequests));
    c.header("X-RateLimit-Remaining", String(remaining));
    c.header("X-RateLimit-Reset", String(Math.ceil(result.resetAt / 1000)));

    if (result.count > maxRequests) {
      c.header("Retry-After", String(resetSeconds));
      return respond.error(c, {
        status: 429,
        code: ZAY_ERROR_CODES.RATE_LIMITED,
        message: "Too many requests, please retry later.",
        details: { retryAfterSeconds: resetSeconds },
      });
    }

    await next();
  };
}
