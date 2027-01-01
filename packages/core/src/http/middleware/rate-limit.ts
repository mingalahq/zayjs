import { isPrivateLanHostname, loadProxyEnv } from "@zay/config";
import { respond } from "@zay/module-sdk";
import { type RateLimitConsumeResult, type RateLimitStore, ZAY_ERROR_CODES } from "@zay/types";
import type { Context, MiddlewareHandler } from "hono";
import { type ZayLogger, zayLogger } from "#kernel/logger";
import type { ZayHonoEnv } from "#rbac/middleware";

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  keyPrefix?: string;
  store?: RateLimitStore | (() => RateLimitStore);
  logger?: ZayLogger;
  /**
   * Controls whether proxy headers (`X-Forwarded-For`, `X-Real-IP`, or `TRUST_PROXY_IP_HEADER`) are trusted.
   * - `false` (default in dev/test): never trusts forwarded headers; uses socket remote address or `"local"`.
   * - `"loopback"` (default in production): trusts 1 hop only when the direct socket peer is a loopback/private proxy IP.
   * - `true`: trusts 1 proxy hop from the right of `X-Forwarded-For`.
   * - positive integer `N`: trusts `N` proxy hops from the right of `X-Forwarded-For`.
   */
  trustProxy?: boolean | number | "loopback";
  /** Optional custom bucket key resolver; return `null` to skip rate limiting for the request. */
  keyResolver?: (c: Context<ZayHonoEnv>) => Promise<string | null> | string | null;
}

function getSocketRemoteAddress(c: Context<ZayHonoEnv>): string | undefined {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: unknown } } } | undefined;
  const remoteAddress = env?.incoming?.socket?.remoteAddress;

  if (typeof remoteAddress === "string" && remoteAddress.trim().length > 0) {
    return remoteAddress.trim();
  }

  return undefined;
}

function isLoopbackOrPrivatePeer(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) {
    return false;
  }

  const normalized = remoteAddress.toLowerCase().replace(/^::ffff:/, "");

  return isPrivateLanHostname(normalized);
}

export function resolveClientIp(
  c: Context<ZayHonoEnv>,
  trustProxy: boolean | number | "loopback" = false,
): string {
  const socketIp = getSocketRemoteAddress(c);

  if (trustProxy === false || (typeof trustProxy === "number" && trustProxy <= 0)) {
    return socketIp ?? "local";
  }

  if (trustProxy === "loopback" && !isLoopbackOrPrivatePeer(socketIp)) {
    return socketIp ?? "local";
  }

  const customIpHeader = loadProxyEnv().trustProxyIpHeader;

  if (customIpHeader) {
    const customIp = c.req.header(customIpHeader)?.trim();

    if (customIp) {
      return customIp;
    }
  }

  const hops = trustProxy === true || trustProxy === "loopback" ? 1 : Math.floor(trustProxy);
  const forwardedHeader = c.req.header("x-forwarded-for");

  if (forwardedHeader) {
    const parts = forwardedHeader
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);

    if (parts.length > 0) {
      const index = Math.max(0, parts.length - hops);
      const selected = parts[index];

      if (selected) {
        return selected;
      }
    }
  }

  const realIp = c.req.header("x-real-ip")?.trim();

  if (realIp) {
    return realIp;
  }

  return socketIp ?? "local";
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

      // FIFO eviction if still above cap within an active burst window
      while (this.buckets.size > 10_000) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey === undefined) {
          break;
        }
        this.buckets.delete(oldestKey);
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
  const logger = options.logger ?? zayLogger;
  const trustProxy = options.trustProxy ?? false;

  return async (c, next) => {
    const now = Date.now();
    const resolvedIdentity = options.keyResolver
      ? await options.keyResolver(c)
      : resolveClientIp(c, trustProxy);

    if (!resolvedIdentity) {
      await next();
      return;
    }

    const key = `${keyPrefix}:${resolvedIdentity}`;

    const activeStore =
      typeof options.store === "function" ? options.store() : (options.store ?? defaultStore);

    let result: RateLimitConsumeResult;

    try {
      result = await activeStore.consume(key, windowMs, maxRequests);
    } catch (error) {
      logger.warn("[RateLimit] Failed to query rate limit store; using local fallback", {
        key,
        error,
      });
      result = defaultStore.consume(key, windowMs);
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
