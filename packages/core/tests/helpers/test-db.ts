import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { createDbClient, type ZayDbClient } from "@zay/db";
import { allCoreTables } from "@zay/db/internal";
import type { ZayConfig } from "@zay/types";
import { migrate as pgMigrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createZayKernel, getKernelInternals } from "#kernel/create-kernel";
import type { ZayKernel, ZayKernelInternals, ZayKernelOptions } from "#kernel/types";

export type ZayKernelTestHandle = Omit<ZayKernel, "remoteQuery"> &
  Pick<ZayKernelInternals, "modules" | "linkRegistry" | "remoteQuery">;

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../db/drizzle", import.meta.url));

let migratedDumpPromise: Promise<Blob | File> | null = null;

async function getMigratedDataDir(): Promise<Blob | File> {
  const prebuiltPath = process.env.ZAY_PGLITE_SNAPSHOT_PATH;

  if (prebuiltPath) {
    return new Blob([readFileSync(prebuiltPath)]);
  }

  if (!migratedDumpPromise) {
    migratedDumpPromise = (async () => {
      const base = new PGlite();
      const baseDb = drizzle(base, { schema: allCoreTables });
      await migrate(baseDb, { migrationsFolder: MIGRATIONS_DIR });
      const dump = await base.dumpDataDir("none");
      await base.close();

      return dump;
    })();
  }

  return migratedDumpPromise;
}

/**
 * Creates an isolated, ephemeral in-process PGlite database client pre-migrated
 * with all Drizzle migrations in `packages/db/drizzle`.
 */
export async function createTestDbClient(): Promise<ZayDbClient<Record<string, unknown>>> {
  const snapshot = await getMigratedDataDir();
  const pg = new PGlite({ loadDataDir: snapshot });
  const db = drizzle(pg, {
    schema: allCoreTables,
  }) as unknown as ZayDbClient<Record<string, unknown>>["db"];

  return {
    pool: {
      query: (sql: string, params?: unknown[]) => pg.query(sql, params),
      exec: async (sql: string) => {
        await pg.exec(sql);
      },
    },
    db,
    async close() {
      await pg.close();
    },
  };
}

/**
 * Connects to a real PostgreSQL server (`DATABASE_URL`) using `pg.Pool` and
 * runs core Drizzle migrations. Used by `postgres-modules.integration.test.ts`.
 */
export async function createRealPostgresDbClient(
  databaseUrl: string,
): Promise<ZayDbClient<Record<string, unknown>>> {
  const client = createDbClient(databaseUrl);
  await pgMigrate(client.db as unknown as Parameters<typeof pgMigrate>[0], {
    migrationsFolder: MIGRATIONS_DIR,
  });

  return client as unknown as ZayDbClient<Record<string, unknown>>;
}

/**
 * Boots a `ZayKernel` backed by an ephemeral migrated PGlite Postgres instance
 * (unless the caller supplies a shared `dbClient` in `options`).
 */
export async function createTestZayKernel(
  config: Partial<ZayConfig> = {},
  options: Omit<ZayKernelOptions, "dbClient"> & {
    dbClient?: ZayDbClient<Record<string, unknown>>;
  } = {},
): Promise<ZayKernelTestHandle> {
  const ownedDb = options.dbClient ? null : await createTestDbClient();
  const dbClient = options.dbClient ?? ownedDb!;
  const kernel = await createZayKernel(config, {
    silentNotifications: true,
    ...options,
    dbClient,
  });

  const internals = getKernelInternals(kernel);
  const originalShutdown = kernel.shutdown.bind(kernel);

  return Object.create(kernel, {
    modules: { value: internals.modules, enumerable: true },
    linkRegistry: { value: internals.linkRegistry, enumerable: true },
    remoteQuery: { value: internals.remoteQuery, enumerable: true },
    ...(ownedDb
      ? {
          shutdown: {
            value: async () => {
              await originalShutdown();
              await ownedDb.close();
            },
            enumerable: true,
          },
        }
      : {}),
  }) as ZayKernelTestHandle;
}
