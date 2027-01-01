import type { ZayDbClient } from "@zay/db";
import type { ModuleDatabaseAccess, ModuleDatabaseTransaction } from "@zay/module-sdk";
import type { ZayLogger } from "../logger.js";
import {
  createScopedTableAccess,
  type ModuleDatabaseScope,
  validateModuleSqlScope,
} from "../module-db-guard.js";
import { withDedicatedConnection } from "../module-migrations.js";

export interface CreateModuleDatabaseAccessParams {
  dbClient?: ZayDbClient<Record<string, unknown>>;
  logger: ZayLogger;
  moduleName: string;
  tablePrefix: string;
  ownedTables: string[];
  readAccess?: string[];
  trustLevel?: "scoped" | "trusted";
}

export function createModuleDatabaseAccess(
  params: CreateModuleDatabaseAccessParams,
): ModuleDatabaseAccess {
  const {
    dbClient,
    logger,
    moduleName,
    tablePrefix,
    ownedTables,
    readAccess = [],
    trustLevel = "scoped",
  } = params;

  const scope: ModuleDatabaseScope = {
    moduleName,
    tablePrefix,
    ownedTables: [...ownedTables],
    readAccess: [...readAccess],
    trustLevel,
  };

  const assertClient = (): ZayDbClient<Record<string, unknown>> => {
    if (!dbClient) {
      throw new Error(
        `Module "${moduleName}" attempted database access, but no dbClient is configured`,
      );
    }

    return dbClient;
  };

  const rootExecutor = {
    async query<TRow = Record<string, unknown>>(
      sql: string,
      queryParams?: unknown[],
    ): Promise<{ rows: TRow[] }> {
      validateModuleSqlScope(sql, scope);

      const client = assertClient();
      const queryResult = await client.pool.query(sql, queryParams);

      return { rows: (queryResult.rows ?? []) as TRow[] };
    },
  };

  return {
    tablePrefix,
    ownedTables: [...ownedTables],
    trustLevel,
    readAccess: [...readAccess],
    query: rootExecutor.query,
    table<TRow = Record<string, unknown>>(tableName: string) {
      return createScopedTableAccess<TRow>(rootExecutor, tableName, scope);
    },
    async transaction<T>(fn: (tx: ModuleDatabaseTransaction) => Promise<T>): Promise<T> {
      const client = assertClient();

      return withDedicatedConnection(client.pool, async (conn) => {
        await conn.query("BEGIN");

        try {
          const txExecutor = {
            async query<TRow = Record<string, unknown>>(
              sql: string,
              queryParams?: unknown[],
            ): Promise<{ rows: TRow[] }> {
              validateModuleSqlScope(sql, scope);

              const queryResult = await conn.query(sql, queryParams);

              return { rows: (queryResult.rows ?? []) as TRow[] };
            },
          };

          const tx: ModuleDatabaseTransaction = {
            query: txExecutor.query,
            table<TRow = Record<string, unknown>>(tableName: string) {
              return createScopedTableAccess<TRow>(txExecutor, tableName, scope);
            },
          };

          const result = await fn(tx);

          await conn.query("COMMIT");

          return result;
        } catch (err) {
          await conn.query("ROLLBACK").catch((error) => {
            logger.warn("[Module] Failed to roll back module transaction", {
              moduleName,
              error,
            });
          });

          throw err;
        }
      });
    },
  };
}
