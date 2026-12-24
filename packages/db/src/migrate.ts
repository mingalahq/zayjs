import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { ZayDbClient } from "./client.js";
import { toPersistenceError } from "./errors.js";

export interface CoreMigrationOptions {
  /** Override migrations folder path (defaults to `@zay/db`'s bundled `drizzle/` folder). */
  migrationsFolder?: string;
}

/**
 * Returns the absolute path to `@zay/db`'s bundled Drizzle SQL migrations directory.
 */
export function getCoreMigrationsFolder(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../drizzle");
}

/**
 * Applies all bundled `@zay/db` Drizzle PostgreSQL migrations to the given `ZayDbClient`.
 */
export async function runCoreMigrations<TSchema extends Record<string, unknown>>(
  dbClient: ZayDbClient<TSchema>,
  options: CoreMigrationOptions = {},
): Promise<void> {
  const migrationsFolder = options.migrationsFolder ?? getCoreMigrationsFolder();

  try {
    await migrate(dbClient.db, { migrationsFolder });
  } catch (error) {
    throw toPersistenceError(error);
  }
}
