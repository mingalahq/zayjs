import type { CacheStore } from "@zay/types";

export type { CacheStore };

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const DEFAULT_MAX_CACHE_ENTRIES = 10_000;

export class InMemoryCacheStore implements CacheStore {
  private readonly store = new Map<string, CacheEntry>();
  private readonly maxEntries: number;

  constructor(options: { maxEntries?: number } = {}) {
    const requestedMax = options.maxEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
    this.maxEntries =
      Number.isFinite(requestedMax) && requestedMax >= 1
        ? Math.floor(requestedMax)
        : DEFAULT_MAX_CACHE_ENTRIES;
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);

    if (!entry) {
      return null;
    }

    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }

    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlMs = 30_000): Promise<void> {
    const now = Date.now();

    if (!this.store.has(key) && this.store.size >= this.maxEntries) {
      for (const [entryKey, entry] of this.store.entries()) {
        if (entry.expiresAt <= now) {
          this.store.delete(entryKey);
        }
      }

      if (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;

        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
    }

    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async delByPrefix(prefix: string): Promise<void> {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}

/**
 * Response field projection helper supporting `?fields=id,title,handle`.
 */
export function projectFields<T extends object>(
  items: T[],
  fieldsParam?: string | null,
): Array<Partial<T>> {
  if (!fieldsParam?.trim()) {
    return items;
  }

  const requested = fieldsParam
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean);

  if (requested.length === 0) {
    return items;
  }

  const FORBIDDEN_PROJECTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);

  return items.map((item) => {
    const record = item as Record<string, unknown>;
    const projected: Record<string, unknown> = {};

    for (const key of requested) {
      if (!FORBIDDEN_PROJECTION_KEYS.has(key) && Object.hasOwn(record, key)) {
        projected[key] = record[key];
      }
    }

    return projected as Partial<T>;
  });
}
