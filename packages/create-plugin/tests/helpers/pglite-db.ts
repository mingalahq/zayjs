import { PGlite } from "@electric-sql/pglite";
import { getCoreMigrationsFolder, type ZayDbClient } from "@zay/db";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

/**
 * Creates an in-process PGlite database with the bundled `@zay/db` core migrations applied,
 * wrapped as the `ZayDbClient` that `createZayKernel` requires.
 */
export async function createMigratedPgliteClient(): Promise<ZayDbClient<Record<string, unknown>>> {
  const pg = new PGlite();
  const db = drizzle(pg);

  await migrate(db, { migrationsFolder: getCoreMigrationsFolder() });

  return {
    pool: {
      query: (sql: string, params?: unknown[]) => pg.query(sql, params),
      exec: async (sql: string) => {
        await pg.exec(sql);
      },
    },
    db: db as unknown as ZayDbClient<Record<string, unknown>>["db"],
    async close() {
      await pg.close();
    },
  };
}
