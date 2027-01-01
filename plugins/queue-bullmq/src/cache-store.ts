import type { CacheStore } from "@zay/types";
import { withTimeout } from "./timeout.js";

export interface RedisLikeClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "PX", ttlMs: number): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  scan?(
    cursor: string,
    matchToken: "MATCH",
    pattern: string,
    countToken: "COUNT",
    count: number,
  ): Promise<[string, string[]]>;
  keys?(pattern: string): Promise<string[]>;
}

const SCAN_BATCH_SIZE = 100;

const DELETE_CHUNK_SIZE = 100;

const DEFAULT_TTL_MS = 30_000;

/**
 * Distributed Redis CacheStore adapter for multi-instance deployments.
 * Uses non-blocking cursor-based `SCAN` for prefix invalidation when available.
 *
 * The `namespace` must be dedicated to cache entries: `clear()` and `delByPrefix("")`
 * delete every key beneath it.
 */
export class RedisCacheStore implements CacheStore {
  constructor(
    private readonly redis: RedisLikeClient,
    private readonly namespace = "zay:cache:",
  ) {}

  async get<T>(key: string): Promise<T | null> {
    const raw = await withTimeout(this.redis.get(`${this.namespace}${key}`), "cache get");

    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): Promise<void> {
    const safeTtlMs = Number.isFinite(ttlMs) && ttlMs > 0 ? Math.ceil(ttlMs) : DEFAULT_TTL_MS;
    await withTimeout(
      this.redis.set(`${this.namespace}${key}`, JSON.stringify(value), "PX", safeTtlMs),
      "cache set",
    );
  }

  async del(key: string): Promise<void> {
    await withTimeout(this.redis.del(`${this.namespace}${key}`), "cache del");
  }

  async delByPrefix(prefix: string): Promise<void> {
    const pattern = `${this.namespace}${prefix}*`;

    if (typeof this.redis.scan === "function") {
      let cursor = "0";

      do {
        const [nextCursor, batch] = await withTimeout(
          this.redis.scan(cursor, "MATCH", pattern, "COUNT", SCAN_BATCH_SIZE),
          "cache scan",
        );
        await this.deleteInChunks(batch);
        cursor = nextCursor;
      } while (cursor !== "0");

      return;
    }

    if (typeof this.redis.keys === "function") {
      const keys = await withTimeout(this.redis.keys(pattern), "cache keys");
      await this.deleteInChunks(keys);
    }
  }

  async clear(): Promise<void> {
    await this.delByPrefix("");
  }

  private async deleteInChunks(keys: readonly string[]): Promise<void> {
    for (let offset = 0; offset < keys.length; offset += DELETE_CHUNK_SIZE) {
      const chunk = keys.slice(offset, offset + DELETE_CHUNK_SIZE);

      if (chunk.length > 0) {
        await withTimeout(this.redis.del(...chunk), "cache del");
      }
    }
  }
}
