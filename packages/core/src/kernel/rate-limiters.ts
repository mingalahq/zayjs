import { loadEnv } from "@zay/config";
import type { ZayConfig } from "@zay/types";
import type { MiddlewareHandler } from "hono";
import { createRateLimitMiddleware, resolveClientIp } from "#http/middleware/rate-limit";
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
  authByAccount: MiddlewareHandler<ZayHonoEnv>;
  storeCartCreate: MiddlewareHandler<ZayHonoEnv>;
  storeSearch: MiddlewareHandler<ZayHonoEnv>;
  checkout: MiddlewareHandler<ZayHonoEnv>;
  promoApply: MiddlewareHandler<ZayHonoEnv>;
  paymentSession: MiddlewareHandler<ZayHonoEnv>;
  paymentWebhook: MiddlewareHandler<ZayHonoEnv>;
  orderLookup: MiddlewareHandler<ZayHonoEnv>;
  adminMutation: MiddlewareHandler<ZayHonoEnv>;
  adminUpload: MiddlewareHandler<ZayHonoEnv>;
  adminCsvImport: MiddlewareHandler<ZayHonoEnv>;
}

export function createKernelRateLimiters(
  config: ZayConfig,
  container: KernelContainer,
): KernelRateLimiters {
  const env = loadEnv();
  const rateLimitCfg = config.server?.rateLimit;
  const windowMs = rateLimitCfg?.windowMs ?? 60_000;
  const trustProxy = rateLimitCfg?.trustProxy ?? env.trustProxy;
  const isTestEnv = env.isTest;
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
    authByAccount: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(
        rateLimitCfg?.authMax ? Math.min(rateLimitCfg.authMax, 15) : undefined,
        rateLimitCfg?.maxRequests,
        15,
        isTestEnv,
      ),
      keyPrefix: "auth-account",
      trustProxy,
      store,
      keyResolver: async (c) => {
        if (c.req.method !== "POST") {
          return null;
        }

        try {
          const cloned = c.req.raw.clone();
          const body = (await cloned.json()) as { email?: unknown };

          if (typeof body?.email === "string" && body.email.trim().length > 0) {
            const clientIp = resolveClientIp(c, trustProxy);

            return `${clientIp}:${body.email.trim().toLowerCase()}`;
          }
        } catch {
          // Non-JSON or unreadable body falls through to IP rate limiter
        }

        return null;
      },
    }),
    storeCartCreate: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 30, isTestEnv),
      keyPrefix: "store-cart-create",
      trustProxy,
      store,
    }),
    paymentWebhook: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 120, isTestEnv),
      keyPrefix: "payment-webhook",
      trustProxy,
      store,
    }),
    storeSearch: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 60, isTestEnv),
      keyPrefix: "store-search",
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
    adminMutation: createRateLimitMiddleware({
      windowMs,
      maxRequests: resolveRateLimitMax(undefined, rateLimitCfg?.maxRequests, 300, isTestEnv),
      keyPrefix: "admin-mutation",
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
