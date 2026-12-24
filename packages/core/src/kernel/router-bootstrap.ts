import { loadEnv } from "@zay/config";
import { respond } from "@zay/module-sdk";
import { Hono } from "hono";
import { deriveSubkey } from "#auth/derive-secret";
import { createAuthRouter } from "#auth/routes";
import {
  createBodyLimitMiddleware,
  createCsrfOriginMiddleware,
  createIdempotencyMiddleware,
  createRequestContextMiddleware,
  securityHeadersMiddleware,
} from "#http/middleware/index";
import { buildOpenApiSpec } from "#http/openapi";
import { handleKernelError } from "#http/utils";
import type { ZayHonoEnv } from "#rbac/middleware";
import { createAdminApp } from "./admin-app.js";
import { createKernelRateLimiters } from "./rate-limiters.js";
import { createStoreApp } from "./store-app.js";
import type { RouterBootstrapOptions } from "./types.js";
import { ZAY_KERNEL_VERSION } from "./version.js";

export { ZAY_KERNEL_VERSION };

export function createKernelApps(opts: RouterBootstrapOptions): {
  app: Hono<ZayHonoEnv>;
  storeApp: Hono<ZayHonoEnv>;
  adminApp: Hono<ZayHonoEnv>;
} {
  const { config, container, adminAuth, customerAuth, dbClient, authMiddleware } = opts;
  const { modules, rbac } = container;

  const app = new Hono<ZayHonoEnv>();
  app.onError(handleKernelError);

  // Global edge middleware: request context, structured logging, security headers, body limit
  app.use(
    "*",
    createRequestContextMiddleware({ logRequests: config.server?.logRequests ?? false }),
  );
  app.use("*", securityHeadersMiddleware);

  const defaultMaxBodyBytes = config.server?.maxBodyBytes ?? 2 * 1024 * 1024;
  const uploadMaxBodyBytes = Math.max(defaultMaxBodyBytes, 7 * 1024 * 1024);
  const defaultBodyLimit = createBodyLimitMiddleware(defaultMaxBodyBytes);
  const uploadBodyLimit = createBodyLimitMiddleware(uploadMaxBodyBytes);
  app.use("*", (c, next) => {
    if (c.req.method === "POST" && c.req.path === "/admin/uploads") {
      return uploadBodyLimit(c, next);
    }

    return defaultBodyLimit(c, next);
  });

  // Rate limit authentication endpoints on the root edge router
  const rateLimiters = createKernelRateLimiters(config, container);
  app.use("/auth/*", rateLimiters.auth);
  app.on("POST", "/auth/*/sign-in/email", rateLimiters.authByAccount);
  app.on("POST", "/auth/*/forget-password", rateLimiters.authByAccount);

  // Initialize actor context defaults before delegating to /store or /admin
  app.use("*", async (c, next) => {
    c.set("principal", null);
    c.set("authUser", null);
    await next();
  });

  const env = loadEnv();
  const allowedOrigins = config.server?.corsOrigins ?? env.corsOrigins;
  const csrfMiddleware = createCsrfOriginMiddleware({
    allowedOrigins,
    allowLanOrigins: env.allowLanOrigins,
  });
  const trustProxy = config.server?.rateLimit?.trustProxy ?? env.trustProxy;
  const idempotencyMiddleware = createIdempotencyMiddleware(container.idempotencyRepo, {
    trustProxy,
  });
  const orderTokenSecret = opts.orderTokenSecret ?? deriveSubkey(env.authSecret, "zay:guest-order");

  // Mount isolated Auth, Invite, and First-Admin Setup router
  app.route(
    "/auth",
    createAuthRouter({
      adminAuth,
      customerAuth,
      usersService: modules.users,
      rbac,
      rbacRepo: container.rbacRepo,
      dbPool: dbClient.pool,
    }),
  );

  // Liveness, readiness, and OpenAPI 3.1 contract
  app.get("/health", (c) =>
    respond.ok(c, {
      status: "ok",
      framework: "zay",
      version: ZAY_KERNEL_VERSION,
      persistence: "postgres",
      authEnabled: true,
      timestamp: new Date().toISOString(),
    }),
  );

  app.get("/health/ready", async (c) => {
    const started = Date.now();
    let dbOk = false;

    try {
      await dbClient.pool.query("SELECT 1");
      dbOk = true;

      for (const check of container.runtimeHealthChecks) {
        await check();
      }

      return respond.ok(c, {
        status: "ready",
        framework: "zay",
        version: ZAY_KERNEL_VERSION,
        persistence: "postgres",
        db: { ok: true, latencyMs: Date.now() - started },
        timestamp: new Date().toISOString(),
      });
    } catch {
      return respond.error(c, {
        status: 503,
        code: "SERVICE_UNAVAILABLE",
        message: "Service readiness check failed",
        details: {
          status: "not_ready",
          db: { ok: dbOk, latencyMs: Date.now() - started },
        },
      });
    }
  });

  let cachedOpenApiSpec: ReturnType<typeof buildOpenApiSpec> | null = null;
  app.get("/openapi.json", (c) => {
    if (!cachedOpenApiSpec) {
      cachedOpenApiSpec = buildOpenApiSpec({
        version: ZAY_KERNEL_VERSION,
      });
    }

    return c.json(cachedOpenApiSpec);
  });

  const storeApp = createStoreApp({
    config,
    container,
    customerAuth,
    rateLimiters,
    csrfMiddleware,
    idempotencyMiddleware,
    orderTokenSecret,
    authMiddleware,
  });

  const adminApp = createAdminApp({
    config,
    container,
    adminAuth,
    rateLimiters,
    csrfMiddleware,
    idempotencyMiddleware,
    allowedOrigins,
    orderTokenSecret,
    authMiddleware,
  });

  return { app, storeApp, adminApp };
}
