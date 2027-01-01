import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadEnv } from "@zay/config";
import { runConfiguredModuleMigrations, zayLogger } from "@zay/core";
import { createDbClient } from "@zay/db";
import type { ZayConfig } from "@zay/types";

async function loadWorkspaceConfig(workspaceRoot: string): Promise<ZayConfig> {
  for (const filename of ["zay.config.ts", "zay.config.js", "zay.config.mjs"]) {
    const candidate = resolve(workspaceRoot, filename);

    if (!existsSync(candidate)) {
      continue;
    }

    const loaded = (await import(pathToFileURL(candidate).href)) as {
      default?: ZayConfig;
    };

    if (loaded.default) {
      return loaded.default;
    }
  }

  throw new Error(`Could not locate zay.config.ts in ${workspaceRoot}.`);
}

async function main(): Promise<void> {
  const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const zayConfig = await loadWorkspaceConfig(workspaceRoot);
  const entries = zayConfig.modules ?? [];

  if (entries.length === 0) {
    zayLogger.info("[zay:db:migrate:modules] No custom modules configured in zay.config.ts.");
    return;
  }

  const env = loadEnv();
  const databaseUrl = process.env.MIGRATION_DATABASE_URL?.trim() || env.databaseUrl;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run custom module migrations.");
  }

  const dbClient = createDbClient(databaseUrl, {
    maxPool: 2,
    statementTimeoutMs: 60_000,
  });

  try {
    const result = await runConfiguredModuleMigrations(dbClient, entries, {
      baseDir: workspaceRoot,
      logger: zayLogger,
    });
    zayLogger.info(
      `[zay:db:migrate:modules] Applied ${result.applied.length} migration(s), skipped ${result.skipped.length}.`,
    );
  } finally {
    await dbClient.close();
  }
}

main().catch((err) => {
  zayLogger.error("[zay:db:migrate:modules] Failed to apply module migrations", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
