import type { ZayConfig } from "@zay/types";
import type { MiddlewareHandler } from "hono";
import { createRateLimitMiddleware } from "#http/middleware/rate-limit";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { KernelContainer } from "./types.js";

const TEST_ENV_DEFAULT_RATE_LIMIT_MAX = 1_000;

function resolveRateLimitMax(
  explicitMax: number | undefined,
  fallbackMax: number | undefined,
  prodDefault: number,
  isTestEnv: boolean,
): number {
  if (explicitMax !== undefined) {
    return explicitMax;
  }

  if (fallbackMax !== undefined) {
    return fallbackMax;
  }

  if (isTestEnv) {
    return TEST_ENV_DEFAULT_RATE_LIMIT_MAX;
  }

  return prodDefault;
}

export interface KernelRateLimiters {
  auth: MiddlewareHandler<ZayHonoEnv>;
  checkout: MiddlewareHandler<ZayHonoEnv>;
  promoApply: MiddlewareHandler<ZayHonoEnv>;
  paymentSession: MiddlewareHandler<ZayHonoEnv>;
  orderLookup: MiddlewareHandler<ZayHonoEnv>;
  adminUpload: MiddlewareHandler<ZayHonoEnv>;
  adminCsvImport: MiddlewareHandler<ZayHonoEnv>;
}

export function createKernelRateLimiters(
  config: ZayConfig,
  container: KernelContainer,
): KernelRateLimiters {
  const rateLimitCfg = config.server?.rateLimit;
  const windowMs = rateLimitCfg?.windowMs ?? 60_000;
  const trustProxy = rateLimitCfg?.trustProxy;
  const isTestEnv = process.env.NODE_ENV === "test";
  const store = () => container.rateLimitStore;

  return {
    auth: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(
        rateLimitCfg?.authMax,
        rateLimitCfg?.maxRequests,
        30,
        isTestEnv,
      ),
      keyPrefix: "auth",
      trustProxy,
      store,
    }),
    checkout: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 120, isTestEnv),
      keyPrefix: "checkout",
      trustProxy,
      store,
    }),
    promoApply: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 30, isTestEnv),
      keyPrefix: "cart-promo",
      trustProxy,
      store,
    }),
    paymentSession: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 30, isTestEnv),
      keyPrefix: "payment-session",
      trustProxy,
      store,
    }),
    orderLookup: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 60, isTestEnv),
      keyPrefix: "order-lookup",
      trustProxy,
      store,
    }),
    adminUpload: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 30, isTestEnv),
      keyPrefix: "admin-upload",
      trustProxy,
      store,
    }),
    adminCsvImport: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 10, isTestEnv),
      keyPrefix: "admin-csv-import",
      trustProxy,
      store,
    }),
  };
}
