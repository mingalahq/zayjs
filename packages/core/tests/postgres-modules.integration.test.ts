import { defineModule } from "@zay/module-sdk";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { applyModuleMigrations } from "../src/kernel/module-loader.js";
import type { ZayHonoEnv } from "../src/rbac/middleware.js";
import { createRealPostgresDbClient, createTestZayKernel } from "./helpers/test-db.js";

const DATABASE_URL = process.env.DATABASE_URL;

describe.skipIf(!DATABASE_URL)("Real PostgreSQL (pg.Pool) Module System Integration", () => {
  it("verifies multi-connection transactions, dollar-quoted migrations, privileged SQL blocking, advisory lock contention/release, and checksums", async () => {
    const dbClient = await createRealPostgresDbClient(DATABASE_URL!);

    const pgMigrations = [
      {
        id: "0001_pg_module_with_dollar_quotes",
        description: "Create table with dollar-quoted default containing semicolons and index",
        upSql: `
            -- Table owned by pg-test module
            CREATE TABLE IF NOT EXISTS mod_pg_test_items (
              id TEXT PRIMARY KEY,
              label TEXT NOT NULL DEFAULT $$default;with;semicolons$$
            );
            CREATE INDEX IF NOT EXISTS idx_mod_pg_test_items_label
              ON mod_pg_test_items (label);
          `,
      },
    ];

    // Clean slate for repeated CI runs
    await dbClient.pool.query(`DROP TABLE IF EXISTS mod_pg_test_items`);
    await dbClient.pool
      .query(`DELETE FROM zay_module_migrations WHERE module_name = 'pg-test'`)
      .catch(() => {});

    const pgModule = defineModule<Hono<ZayHonoEnv>>({
      manifest: {
        name: "pg-test",
        version: "0.1.0",
        distribution: "private",
        tablePrefix: "mod_pg_test_",
      },
      database: {
        tablePrefix: "mod_pg_test_",
        tables: { mod_pg_test_items: {} },
        migrations: pgMigrations,
      },
      register(ctx) {
        ctx.services.register("pgTest.db", ctx.db);
      },
    });

    const kernel = await createTestZayKernel({ modules: [pgModule] }, { dbClient });

    try {
      // 1. Advisory lock contention on a separate pool connection must fail closed
      const holder = await dbClient.pool.connect!();

      try {
        const lockRes = await holder.query(`SELECT pg_try_advisory_lock(74291834) AS acquired`);
        expect((lockRes.rows[0] as { acquired: boolean }).acquired).toBe(true);

        await expect(
          applyModuleMigrations(dbClient, [{ moduleName: "pg-test", migrations: pgMigrations }]),
        ).rejects.toThrow(/advisory lock/i);

        await holder.query(`SELECT pg_advisory_unlock(74291834)`);
      } finally {
        holder.release();
      }

      // 2. Privileged routine DDL (CREATE FUNCTION) must be blocked by SQL isolation
      await expect(
        applyModuleMigrations(dbClient, [
          {
            moduleName: "pg-test",
            migrations: [
              {
                id: "0000_blocked_function",
                upSql: `
                  CREATE OR REPLACE FUNCTION mod_pg_test_double(val INTEGER)
                  RETURNS INTEGER AS $$
                  BEGIN
                    RETURN val * 2;
                  END;
                  $$ LANGUAGE plpgsql;
                `,
              },
            ],
          },
        ]),
      ).rejects.toThrow(/forbidden in module queries/i);

      // 3. Once released, multi-statement migration with dollar-quoted semicolons succeeds
      const applied = await applyModuleMigrations(dbClient, [
        { moduleName: "pg-test", migrations: pgMigrations },
      ]);
      expect(applied.applied).toHaveLength(1);

      // Advisory lock must have been released so a second call succeeds & skips
      const rerun = await applyModuleMigrations(dbClient, [
        { moduleName: "pg-test", migrations: pgMigrations },
      ]);
      expect(rerun.skipped).toHaveLength(1);

      // Dollar-quoted default containing semicolons works on real PostgreSQL
      await dbClient.pool.query(`INSERT INTO mod_pg_test_items (id) VALUES ($1)`, ["default_1"]);
      const defaultRes = await dbClient.pool.query(
        `SELECT label FROM mod_pg_test_items WHERE id = $1`,
        ["default_1"],
      );
      expect((defaultRes.rows[0] as { label: string }).label).toBe("default;with;semicolons");
      await dbClient.pool.query(`DELETE FROM mod_pg_test_items WHERE id = $1`, ["default_1"]);

      // 4. Checksum mismatch fails when historical migration SQL changes
      await expect(
        applyModuleMigrations(dbClient, [
          {
            moduleName: "pg-test",
            migrations: [
              {
                id: "0001_pg_module_with_dollar_quotes",
                upSql: `CREATE TABLE mod_pg_test_tampered (id TEXT PRIMARY KEY);`,
              },
            ],
          },
        ]),
      ).rejects.toThrow(/Migration checksum mismatch/);

      // 4. Multi-connection pool transaction commits on success and rolls back on SQL error
      type PgTestTx = { query: (sql: string, params?: unknown[]) => Promise<unknown> };
      const dbAccess = kernel.moduleServices.get<{
        transaction: (fn: (tx: PgTestTx) => Promise<void>) => Promise<void>;
      }>("pgTest.db");

      if (!dbAccess) {
        throw new Error("Expected pgTest.db service to be registered");
      }

      await dbAccess.transaction(async (tx: PgTestTx) => {
        await tx.query(`INSERT INTO mod_pg_test_items (id, label) VALUES ($1, $2)`, [
          "ok_1",
          "Persisted",
        ]);
      });

      await expect(
        dbAccess.transaction(async (tx: PgTestTx) => {
          await tx.query(`INSERT INTO mod_pg_test_items (id, label) VALUES ($1, $2)`, [
            "fail_1",
            "ShouldRollback",
          ]);
          // Trigger real PostgreSQL unique constraint violation
          await tx.query(`INSERT INTO mod_pg_test_items (id, label) VALUES ($1, $2)`, [
            "ok_1",
            "DuplicatePK",
          ]);
        }),
      ).rejects.toThrow();

      const rows = await dbClient.pool.query(
        `SELECT id, label FROM mod_pg_test_items ORDER BY id ASC`,
      );
      expect(rows.rows).toEqual([{ id: "ok_1", label: "Persisted" }]);
    } finally {
      await kernel.shutdown();
      await dbClient.close();
    }
  });
});
