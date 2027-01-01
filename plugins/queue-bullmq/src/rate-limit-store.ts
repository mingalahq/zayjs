import { randomUUID } from "node:crypto";
import type { RateLimitConsumeResult, RateLimitStore } from "@zay/types";
import { withTimeout } from "./timeout.js";

export interface RedisEvalLike {
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local member = ARGV[3]
local window_start = now - window_ms

redis.call("ZREMRANGEBYSCORE", key, 0, window_start)
redis.call("ZADD", key, now, member)
local count = redis.call("ZCARD", key)
local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
redis.call("PEXPIRE", key, window_ms)

local reset_at = now + window_ms
if oldest[2] then
  reset_at = tonumber(oldest[2]) + window_ms
end
return { count, reset_at }
`;

export class RedisRateLimitStore implements RateLimitStore {
  private readonly keyPrefix: string;

  constructor(
    private readonly redis: RedisEvalLike,
    prefix = "zay",
  ) {
    const normalized = prefix.trim().replace(/:+$/, "");
    this.keyPrefix = normalized.length > 0 ? normalized : "zay";
  }

  async consume(key: string, windowMs: number): Promise<RateLimitConsumeResult> {
    const now = Date.now();
    const member = `${now}:${randomUUID()}`;
    const result: unknown = await withTimeout(
      this.redis.eval(SLIDING_WINDOW_LUA, 1, `${this.keyPrefix}:rl:${key}`, now, windowMs, member),
      "rate-limit eval",
    );

    if (!Array.isArray(result) || result.length < 2) {
      throw new Error("[@zay/queue-bullmq] Unexpected rate-limit Lua response from Redis.");
    }

    return {
      count: Number(result[0] ?? 1),
      resetAt: Number(result[1] ?? now + windowMs),
    };
  }
}
