import { networkInterfaces } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { buildOriginUrl, createCorsOriginResolver, type EnvConfig, loadEnv } from "@zay/config";
import { createZayKernel, respond, zayLogger } from "@zay/core";
import { createDbClient } from "@zay/db";
import { ZAY_ERROR_CODES } from "@zay/types";
import { Hono } from "hono";
import { cors } from "hono/cors";
import zayConfig from "../../../zay.config.js";
import { createShutdownHandler } from "./shutdown.js";
import { createLocalUploadsRouter } from "./uploads.js";

type Kernel = Awaited<ReturnType<typeof createZayKernel>>;

/** Keep-alive must outlast common proxy idle timeouts (60s) to avoid sporadic 502s. */
const KEEP_ALIVE_TIMEOUT_MS = 65_000;
const HEADERS_TIMEOUT_MS = 66_000;
const CORS_PREFLIGHT_MAX_AGE_SECONDS = 600;

function getLanIpv4Addresses(): string[] {
  const nets = networkInterfaces();
  const addresses: string[] = [];

  for (const group of Object.values(nets)) {
    for (const iface of group ?? []) {
      if (iface.family === "IPv4" && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }

  return addresses;
}

/** Derives the auth base URL from the final listening port unless `AUTH_URL` is explicit. */
function resolveAuthBaseUrl(env: EnvConfig, port: number): string {
  if (port === env.port) {
    return env.authBaseUrl;
  }

  if (env.hasExplicitAuthUrl) {
    return env.authBaseUrl;
  }

  return buildOriginUrl(port);
}

function createRootApp(options: {
  kernel: Kernel;
  allowedOrigins: readonly string[];
  allowLanOrigins: boolean;
  uploadsDir: string;
}): Hono {
  const rootApp = new Hono();

  rootApp.onError((err, c) => {
    zayLogger.error("[zay:server] Unhandled error outside the kernel:", err);

    return respond.error(c, {
      status: 500,
      code: ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR,
      message: "An unexpected error occurred.",
    });
  });

  const resolveAllowedOrigin = createCorsOriginResolver(
    options.allowedOrigins,
    options.allowLanOrigins,
  );

  rootApp.use(
    "*",
    cors({
      origin: (origin) => resolveAllowedOrigin(origin),
      credentials: true,
      maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "x-publishable-api-key",
        "Idempotency-Key",
        "X-Request-Id",
      ],
      exposeHeaders: [
        "X-Request-Id",
        "X-Idempotency-Replayed",
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "Retry-After",
        "set-auth-token",
      ],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );
  rootApp.route("/uploads", createLocalUploadsRouter(options.uploadsDir));
  rootApp.route("/", options.kernel.app);

  return rootApp;
}

function warnIfInsecureProductionDb(dbUrl: string): void {
  try {
    const parsedDbUrl = new URL(dbUrl);
    const isLocalDbHost =
      parsedDbUrl.hostname === "localhost" ||
      parsedDbUrl.hostname === "127.0.0.1" ||
      parsedDbUrl.hostname === "::1";
    const sslMode = parsedDbUrl.searchParams.get("sslmode")?.toLowerCase();
    const isSecureSsl =
      sslMode === "require" || sslMode === "verify-ca" || sslMode === "verify-full";

    if (!isLocalDbHost && !isSecureSsl) {
      zayLogger.warn(
        "[zay:server] Production DATABASE_URL targets a remote host without sslmode=require or sslmode=verify-full.",
      );
    }
  } catch {
    // Ignore non-URL connection strings
  }
}

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const dbUrl = zayConfig.database?.url ?? env.databaseUrl;
  const port = zayConfig.server?.port ?? env.port;

  if (!dbUrl) {
    throw new Error(
      "[zay:server] DATABASE_URL (or zayConfig.database.url) is required for PostgreSQL persistence.",
    );
  }

  const allowedOrigins = zayConfig.server?.corsOrigins ?? env.corsOrigins;

  if (env.isProduction && allowedOrigins.length === 0) {
    zayLogger.warn(
      "[zay:server] CORS_ORIGINS is empty in production; browser clients on other origins will be rejected.",
    );
  }

  if (env.isProduction) {
    warnIfInsecureProductionDb(dbUrl);
  }

  const dbClient = createDbClient<Record<string, unknown>>(dbUrl, undefined, {
    max: env.dbPoolMax ?? 20,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    queryTimeoutMs: 15_000,
    onPoolError: (err) => {
      zayLogger.error("[zay:server] Unexpected PostgreSQL pool error:", err);
    },
  });
  const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

  let kernel: Kernel | undefined;

  try {
    kernel = await createZayKernel(zayConfig, {
      dbClient,
      authBaseUrl: resolveAuthBaseUrl(env, port),
      workerMode: env.workerMode,
      moduleBaseDir: workspaceRoot,
    });

    const rootApp = createRootApp({
      kernel,
      allowedOrigins,
      allowLanOrigins: env.allowLanOrigins,
      uploadsDir: zayConfig.providerOptions?.localStorageDir ?? env.storageDir,
    });

    // Run runtime health checks registered by active plugins (e.g. Redis ping for @zay/queue-bullmq)
    await kernel.healthCheck();
    await kernel.start();

    const activeKernel = kernel;
    const server = serve({ fetch: rootApp.fetch, port }, () => {
      zayLogger.info(`[zay:server] Listening on ${buildOriginUrl(port)}`);

      if (env.allowLanOrigins) {
        for (const ip of getLanIpv4Addresses()) {
          zayLogger.info(`[zay:server] LAN access:   ${buildOriginUrl(port, ip)}`);
        }
      }

      zayLogger.info("[zay:server] Persistence: postgres");
      zayLogger.info(
        `[zay:server] Queue/Scale: ${activeKernel.queueMode} (role=${activeKernel.workerMode})`,
      );
      zayLogger.info("[zay:server] Auth:        enabled (/auth/*)");
      zayLogger.info(`[zay:server] Loaded plugins: ${activeKernel.plugins.length}`);
      zayLogger.info(`[zay:server] Loaded modules: ${activeKernel.customModules.length}`);
    });

    if ("keepAliveTimeout" in server) {
      server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
    }

    if ("headersTimeout" in server) {
      server.headersTimeout = HEADERS_TIMEOUT_MS;
    }

    const shutdown = createShutdownHandler({
      server,
      stopKernel: () => activeKernel.shutdown(),
      closeDatabase: () => dbClient.close(),
      exit: (exitCode) => process.exit(exitCode),
      logger: zayLogger,
    });

    server.on("error", (err) => {
      zayLogger.error("[zay:server] HTTP server error:", err);
      void shutdown("server error", 1);
    });
    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));
    process.on("unhandledRejection", (reason) => {
      zayLogger.error("[zay:server] Unhandled promise rejection:", reason);
      void shutdown("unhandledRejection", 1);
    });
    process.on("uncaughtException", (err) => {
      zayLogger.error("[zay:server] Uncaught exception:", err);
      void shutdown("uncaughtException", 1);
    });
  } catch (err) {
    // Boot failed before the HTTP server took ownership of these resources.
    try {
      await kernel?.shutdown();
    } catch (shutdownErr) {
      zayLogger.error(
        "[zay:server] Error while stopping the kernel after boot failure:",
        shutdownErr,
      );
    }

    try {
      await dbClient.close();
    } catch (closeErr) {
      zayLogger.error(
        "[zay:server] Error while closing the database after boot failure:",
        closeErr,
      );
    }

    throw err;
  }
}

bootstrap().catch((err) => {
  zayLogger.error("[zay:server] Fatal boot error:", err);
  process.exit(1);
});
