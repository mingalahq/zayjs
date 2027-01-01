import { createHash } from "node:crypto";
import type { ZayDbClient, ZayQueryExecutor } from "@zay/db";
import {
  deriveModuleTablePrefix,
  type ModuleMigrationEntry,
  type ModuleMigrationPlan,
  type ZayModule,
  type ZayModuleEntry,
} from "@zay/module-sdk";
import { type ZayLogger, zayLogger } from "./logger.js";
import {
  type ModuleDatabaseScope,
  splitModuleSqlStatements,
  validateModuleSqlScope,
} from "./module-db-guard.js";
import { isModuleDeclaration, resolveModuleDeclaration } from "./module-resolver.js";

export interface AppliedModuleMigrationRecord {
  moduleName: string;
  migrationId: string;
  checksum: string;
  appliedAt: string;
}

const MIGRATION_ADVISORY_LOCK_ID = 74291834;

export class ModuleMigrationError extends Error {
  readonly code = "MODULE_MIGRATION_ERROR";

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ModuleMigrationError";
  }
}

export function computeMigrationChecksum(upSql: string): string {
  return createHash("sha256").update(upSql.trim()).digest("hex");
}

export function validateModuleTableOwnership(
  moduleName: string,
  tablePrefix: string,
  tableKeys: readonly string[],
): void {
  for (const tableKey of tableKeys) {
    if (!tableKey.startsWith(tablePrefix)) {
      throw new ModuleMigrationError(
        `Module "${moduleName}" declared table "${tableKey}" which does not match its owned tablePrefix "${tablePrefix}"`,
      );
    }
  }
}

export function createTablePrefixCollisionError(
  moduleName: string,
  tablePrefix: string,
  existingModuleName: string,
): Error {
  return new Error(
    `Module "${moduleName}" tablePrefix "${tablePrefix}" collides with module "${existingModuleName}". Set a unique manifest.tablePrefix on the module that has no tables yet; changing a prefix does not rename existing tables.`,
  );
}

const VALID_MODULE_TABLE_PREFIX = /^mod_[a-z][a-z0-9_]*_$/;

export function prepareModuleMigrationPlan(
  moduleDefinition: Pick<ZayModule, "manifest" | "database">,
): ModuleMigrationPlan {
  const manifestPrefix = moduleDefinition.manifest.tablePrefix;
  const databasePrefix = moduleDefinition.database?.tablePrefix;

  if (
    manifestPrefix !== undefined &&
    databasePrefix !== undefined &&
    manifestPrefix !== databasePrefix
  ) {
    throw new ModuleMigrationError(
      `Module "${moduleDefinition.manifest.name}" database.tablePrefix ("${databasePrefix}") must match manifest.tablePrefix ("${manifestPrefix}")`,
    );
  }

  const tablePrefix =
    manifestPrefix ?? databasePrefix ?? deriveModuleTablePrefix(moduleDefinition.manifest.name);

  if (!VALID_MODULE_TABLE_PREFIX.test(tablePrefix)) {
    throw new ModuleMigrationError(
      `Module "${moduleDefinition.manifest.name}" has invalid tablePrefix "${tablePrefix}" (must match ^mod_[a-z][a-z0-9_]*_$)`,
    );
  }

  const ownedTables = Object.keys(moduleDefinition.database?.tables ?? {});

  validateModuleTableOwnership(moduleDefinition.manifest.name, tablePrefix, ownedTables);

  const seenIds = new Set<string>();
  const migrations = (moduleDefinition.database?.migrations ?? []).map((migration) => {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(migration.id)) {
      throw new ModuleMigrationError(
        `Module "${moduleDefinition.manifest.name}" has invalid migration ID "${migration.id}"`,
      );
    }

    if (seenIds.has(migration.id)) {
      throw new ModuleMigrationError(
        `Module "${moduleDefinition.manifest.name}" has duplicate migration ID "${migration.id}"`,
      );
    }

    seenIds.add(migration.id);

    if (!migration.upSql?.trim()) {
      throw new ModuleMigrationError(
        `Module "${moduleDefinition.manifest.name}" migration "${migration.id}" has empty upSql`,
      );
    }

    return {
      id: migration.id,
      description: migration.description,
      hasDownSql: Boolean(migration.downSql && migration.downSql.trim().length > 0),
    };
  });

  return {
    moduleName: moduleDefinition.manifest.name,
    moduleVersion: moduleDefinition.manifest.version,
    tablePrefix,
    ownedTables,
    migrations,
    autoRunAtStartup: false,
  };
}

export async function withDedicatedConnection<T>(
  pool: ZayQueryExecutor,
  fn: (conn: {
    query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
    exec?(sql: string): Promise<void>;
  }) => Promise<T>,
): Promise<T> {
  if (typeof pool.connect === "function") {
    const client = await pool.connect();

    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  return fn(pool);
}

function getMigrationTablePrefix(moduleEntry: {
  moduleName: string;
  scope?: ModuleDatabaseScope;
}): string {
  return moduleEntry.scope?.tablePrefix ?? deriveModuleTablePrefix(moduleEntry.moduleName);
}

/**
 * Explicit, auditable module migration runner.
 * - Never invoked automatically during normal server startup.
 * - Uses a single dedicated database connection for advisory locking and execution.
 * - Rejects different modules that share a `tablePrefix` before running any SQL.
 * - Fails closed if the advisory lock cannot be acquired.
 * - Wraps each migration + tracking insert in a transaction (`BEGIN`/`COMMIT`/`ROLLBACK`).
 * - Verifies SHA-256 checksums on already-applied migrations to detect tampering.
 * - Keeps `dryRun: true` strictly non-mutating (zero DDL or DML writes).
 */
export async function applyModuleMigrations(
  dbClient: ZayDbClient<Record<string, unknown>>,
  modules: ReadonlyArray<{
    moduleName: string;
    migrations: ReadonlyArray<ModuleMigrationEntry>;
    scope?: ModuleDatabaseScope;
  }>,
  options: { dryRun?: boolean; logger?: ZayLogger } = {},
): Promise<{
  dryRun: boolean;
  applied: AppliedModuleMigrationRecord[];
  skipped: Array<{ moduleName: string; migrationId: string; checksum: string }>;
}> {
  const dryRun = Boolean(options.dryRun);
  const logger = options.logger ?? zayLogger;
  const applied: AppliedModuleMigrationRecord[] = [];
  const skipped: Array<{ moduleName: string; migrationId: string; checksum: string }> = [];

  const moduleNamesByPrefix = new Map<string, string>();

  for (const moduleEntry of modules) {
    const tablePrefix = getMigrationTablePrefix(moduleEntry);
    const existingModuleName = moduleNamesByPrefix.get(tablePrefix);

    if (existingModuleName !== undefined && existingModuleName !== moduleEntry.moduleName) {
      throw createTablePrefixCollisionError(
        moduleEntry.moduleName,
        tablePrefix,
        existingModuleName,
      );
    }

    moduleNamesByPrefix.set(tablePrefix, moduleEntry.moduleName);

    const seen = new Set<string>();

    for (const migration of moduleEntry.migrations) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(migration.id)) {
        throw new ModuleMigrationError(
          `Module "${moduleEntry.moduleName}" has invalid migration ID "${migration.id}"`,
        );
      }

      if (seen.has(migration.id)) {
        throw new ModuleMigrationError(
          `Module "${moduleEntry.moduleName}" has duplicate migration ID "${migration.id}"`,
        );
      }

      seen.add(migration.id);

      if (!migration.upSql?.trim()) {
        throw new ModuleMigrationError(
          `Module "${moduleEntry.moduleName}" migration "${migration.id}" has empty upSql`,
        );
      }
    }
  }

  async function loadExistingMigrationChecksums(
    conn: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> },
    dryRun: boolean,
  ): Promise<Map<string, string>> {
    let existingRows: Array<{
      module_name: string;
      migration_id: string;
      checksum?: string;
    }> = [];

    if (dryRun) {
      const regRes = await conn.query(`SELECT to_regclass('zay_module_migrations') AS tbl`);
      const row = regRes.rows[0] as { tbl?: string | null } | undefined;

      if (row?.tbl) {
        const existing = await conn.query(
          `SELECT module_name, migration_id, checksum FROM zay_module_migrations`,
        );
        existingRows = existing.rows as typeof existingRows;
      }
    } else {
      await conn.query(`
      CREATE TABLE IF NOT EXISTS zay_module_migrations (
        module_name TEXT NOT NULL,
        migration_id TEXT NOT NULL,
        checksum TEXT NOT NULL DEFAULT '',
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (module_name, migration_id)
      )
    `);
      await conn.query(
        `ALTER TABLE zay_module_migrations ADD COLUMN IF NOT EXISTS checksum TEXT NOT NULL DEFAULT ''`,
      );

      const existing = await conn.query(
        `SELECT module_name, migration_id, checksum FROM zay_module_migrations`,
      );
      existingRows = existing.rows as typeof existingRows;
    }

    const existingMap = new Map<string, string>();

    for (const row of existingRows) {
      existingMap.set(`${row.module_name}::${row.migration_id}`, row.checksum ?? "");
    }

    return existingMap;
  }

  async function acquireMigrationLock(
    conn: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> },
    dryRun: boolean,
  ): Promise<boolean> {
    if (dryRun) {
      return false;
    }

    const lockRes = await conn.query(`SELECT pg_try_advisory_lock($1) AS acquired`, [
      MIGRATION_ADVISORY_LOCK_ID,
    ]);
    const acquired = Boolean((lockRes.rows[0] as { acquired?: boolean } | undefined)?.acquired);

    if (!acquired) {
      throw new ModuleMigrationError(
        `Could not acquire module migration advisory lock (${MIGRATION_ADVISORY_LOCK_ID}); another migration is currently running`,
      );
    }

    return true;
  }
  async function executeSingleMigration(
    conn: {
      query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
      exec?: (sql: string) => Promise<void>;
    },
    moduleName: string,
    migration: { id: string; upSql: string },
    effectiveScope: ModuleDatabaseScope,
    existingMap: Map<string, string>,
  ): Promise<void> {
    const key = `${moduleName}::${migration.id}`;
    const checksum = computeMigrationChecksum(migration.upSql);

    if (existingMap.has(key)) {
      const recordedChecksum = existingMap.get(key) ?? "";

      if (recordedChecksum && recordedChecksum !== checksum) {
        throw new ModuleMigrationError(
          `Migration checksum mismatch for "${moduleName}" migration "${migration.id}": historical migration SQL was modified (expected ${recordedChecksum}, got ${checksum})`,
        );
      }

      skipped.push({ moduleName, migrationId: migration.id, checksum });
      return;
    }

    for (const stmt of splitModuleSqlStatements(migration.upSql)) {
      validateModuleSqlScope(stmt, effectiveScope);
    }

    if (!dryRun) {
      await conn.query("BEGIN");

      try {
        if (typeof conn.exec === "function") {
          await conn.exec(migration.upSql);
        } else {
          await conn.query(migration.upSql);
        }

        await conn.query(
          `INSERT INTO zay_module_migrations (module_name, migration_id, checksum) VALUES ($1, $2, $3)`,
          [moduleName, migration.id, checksum],
        );
        await conn.query("COMMIT");
      } catch (err) {
        await conn.query("ROLLBACK").catch((error) => {
          logger.warn("[Migrations] Failed to roll back migration transaction", {
            moduleName,
            migrationId: migration.id,
            error,
          });
        });

        throw err;
      }
    }

    applied.push({
      moduleName,
      migrationId: migration.id,
      checksum,
      appliedAt: new Date().toISOString(),
    });
  }

  return withDedicatedConnection(dbClient.pool, async (conn) => {
    const lockAcquired = await acquireMigrationLock(conn, dryRun);

    try {
      const existingMap = await loadExistingMigrationChecksums(conn, dryRun);

      for (const moduleEntry of modules) {
        const effectiveScope: ModuleDatabaseScope = moduleEntry.scope ?? {
          moduleName: moduleEntry.moduleName,
          tablePrefix: getMigrationTablePrefix(moduleEntry),
          ownedTables: [],
          readAccess: [],
          trustLevel: "scoped",
        };

        for (const migration of moduleEntry.migrations) {
          await executeSingleMigration(
            conn,
            moduleEntry.moduleName,
            migration,
            effectiveScope,
            existingMap,
          );
        }
      }

      return { dryRun, applied, skipped };
    } finally {
      if (lockAcquired) {
        await conn
          .query(`SELECT pg_advisory_unlock($1)`, [MIGRATION_ADVISORY_LOCK_ID])
          .catch((error) => {
            logger.warn("[Migrations] Failed to release migration advisory lock", {
              lockId: MIGRATION_ADVISORY_LOCK_ID,
              error,
            });
          });
      }
    }
  });
}

/**
 * Resolves `zay.config.ts` `modules` entries and runs their explicit SQL migrations
 * via `applyModuleMigrations()`.
 */
export async function runConfiguredModuleMigrations(
  dbClient: ZayDbClient<Record<string, unknown>>,
  entries: ReadonlyArray<ZayModuleEntry>,
  options: { baseDir?: string; dryRun?: boolean; logger?: ZayLogger } = {},
): Promise<{
  dryRun: boolean;
  applied: AppliedModuleMigrationRecord[];
  skipped: Array<{ moduleName: string; migrationId: string; checksum: string }>;
}> {
  const baseDir = options.baseDir ?? process.cwd();
  const migrationInputs: Array<{
    moduleName: string;
    migrations: ReadonlyArray<ModuleMigrationEntry>;
    scope: ModuleDatabaseScope;
  }> = [];

  for (const entry of entries) {
    const resolved = isModuleDeclaration(entry)
      ? await resolveModuleDeclaration(entry, baseDir)
      : entry;
    const plan = prepareModuleMigrationPlan(resolved);
    const migrations = resolved.database?.migrations ?? [];

    if (migrations.length === 0) {
      continue;
    }

    migrationInputs.push({
      moduleName: plan.moduleName,
      migrations,
      scope: {
        moduleName: plan.moduleName,
        tablePrefix: plan.tablePrefix,
        ownedTables: Object.keys(resolved.database?.tables ?? {}),
        trustLevel: resolved.manifest.trustLevel ?? "scoped",
        readAccess: [...(resolved.manifest.readAccess ?? [])],
      },
    });
  }

  if (migrationInputs.length === 0) {
    return { dryRun: Boolean(options.dryRun), applied: [], skipped: [] };
  }

  return applyModuleMigrations(dbClient, migrationInputs, {
    dryRun: options.dryRun,
    logger: options.logger,
  });
}
