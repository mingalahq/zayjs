import { defineModule, type ModuleDatabaseAccess } from "@zay/module-sdk";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { applyModuleMigrations } from "../src/kernel/module-loader.js";
import { requirePermission, type ZayHonoEnv } from "../src/rbac/middleware.js";
import { createTestDbClient, createTestZayKernel } from "./helpers/test-db.js";

const modRestaurantTables = pgTable("mod_restaurant_tables", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  seats: integer("seats").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

const modRestaurantReservations = pgTable("mod_restaurant_reservations", {
  id: text("id").primaryKey(),
  tableId: text("table_id").notNull(),
  guestName: text("guest_name").notNull(),
  partySize: integer("party_size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

const restaurantMigrations = [
  {
    id: "0001_restaurant_init",
    description: "Create mod_restaurant_tables and mod_restaurant_reservations",
    upSql: `
      CREATE TABLE IF NOT EXISTS mod_restaurant_tables (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        seats INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS mod_restaurant_reservations (
        id TEXT PRIMARY KEY,
        table_id TEXT NOT NULL,
        guest_name TEXT NOT NULL,
        party_size INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS mod_restaurant_reservations;
      DROP TABLE IF EXISTS mod_restaurant_tables;
    `,
  },
];

class PersistentRestaurantService {
  constructor(
    private readonly db: ModuleDatabaseAccess,
    private readonly maxPartySize: number,
  ) {}

  async addTable(input: { id: string; code: string; seats: number }) {
    const res = await this.db.query<{ id: string; code: string; seats: number }>(
      `INSERT INTO mod_restaurant_tables (id, code, seats) VALUES ($1, $2, $3) RETURNING id, code, seats`,
      [input.id, input.code, input.seats],
    );

    return res.rows[0]!;
  }

  async listTables() {
    const res = await this.db.query<{ id: string; code: string; seats: number }>(
      `SELECT id, code, seats FROM mod_restaurant_tables ORDER BY id ASC`,
    );

    return res.rows;
  }

  async createReservation(input: {
    id: string;
    tableId: string;
    guestName: string;
    partySize: number;
  }) {
    if (input.partySize > this.maxPartySize) {
      throw new Error(`Party size exceeds maxPartySize (${this.maxPartySize})`);
    }

    return this.db.transaction(async (tx) => {
      const tbl = await tx.query<{ seats: number }>(
        `SELECT seats FROM mod_restaurant_tables WHERE id = $1`,
        [input.tableId],
      );
      const table = tbl.rows[0];

      if (!table) {
        throw new Error(`Table "${input.tableId}" not found`);
      }

      if (input.partySize > table.seats) {
        throw new Error(`Party size ${input.partySize} exceeds capacity ${table.seats}`);
      }

      const res = await tx.query<{
        id: string;
        table_id: string;
        guest_name: string;
        party_size: number;
      }>(
        `INSERT INTO mod_restaurant_reservations (id, table_id, guest_name, party_size) VALUES ($1, $2, $3, $4) RETURNING id, table_id, guest_name, party_size`,
        [input.id, input.tableId, input.guestName, input.partySize],
      );

      return res.rows[0]!;
    });
  }
}

describe("Custom Module System Real PostgreSQL (PGlite) Integration", () => {
  it("persists Restaurant module data, enforces RBAC, runs safe migrations, and cleans up on shutdown", async () => {
    const dbClient = await createTestDbClient();

    const restaurantModule = defineModule<Hono<ZayHonoEnv>, { maxPartySize?: number }>({
      manifest: {
        name: "restaurant",
        version: "0.1.0",
        distribution: "private",
        compatibility: { core: ">=0.1.0 <1.0.0", sdk: "^0.1.0" },
        tablePrefix: "mod_restaurant_",
      },
      configSchema: z.object({
        maxPartySize: z.number().int().positive().default(6),
      }),
      database: {
        tablePrefix: "mod_restaurant_",
        tables: {
          mod_restaurant_tables: modRestaurantTables,
          mod_restaurant_reservations: modRestaurantReservations,
        },
        migrations: restaurantMigrations,
      },
      permissions: [
        { key: "restaurant:read", description: "View restaurant data", module: "restaurant" },
        { key: "restaurant:write", description: "Manage restaurant data", module: "restaurant" },
      ],
      admin: {
        navigation: [
          {
            id: "restaurant.nav",
            label: "Restaurant",
            path: "/restaurant",
            requiredPermission: "restaurant:read",
          },
        ],
      },
      register(ctx) {
        const svc = new PersistentRestaurantService(ctx.db, ctx.config.maxPartySize ?? 6);
        ctx.services.register("restaurant.service", svc);

        const storeRouter = new Hono<ZayHonoEnv>();
        storeRouter.get("/tables", async (c) => c.json({ tables: await svc.listTables() }));
        storeRouter.post("/reservations", async (c) => {
          const body = (await c.req.json()) as {
            id: string;
            tableId: string;
            guestName: string;
            partySize: number;
          };

          try {
            const reservation = await svc.createReservation(body);
            return c.json({ reservation }, 201);
          } catch (err) {
            return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
          }
        });
        ctx.mountStoreRouter("restaurant", storeRouter);

        const adminRouter = new Hono<ZayHonoEnv>();
        adminRouter.post("/tables", requirePermission(ctx.rbac, "restaurant:write"), async (c) => {
          const body = (await c.req.json()) as {
            id: string;
            code: string;
            seats: number;
          };
          const table = await svc.addTable(body);

          return c.json({ table }, 201);
        });
        ctx.mountAdminRouter("restaurant", adminRouter);
      },
    });

    const kernel = await createTestZayKernel(
      { modules: [restaurantModule] },
      {
        dbClient,
        authMiddleware: async (c, next) => {
          const role = c.req.header("x-zay-role");
          c.set("principal", role ? { id: "usr_1", roles: [role] } : null);
          await next();
        },
      },
    );

    try {
      // 1. Normal startup must NOT silently run module migrations
      const beforeReg = await dbClient.pool.query(
        `SELECT to_regclass('mod_restaurant_tables') AS tbl`,
      );
      expect((beforeReg.rows[0] as { tbl: string | null }).tbl).toBeNull();

      // 2. Dry-run migration must be strictly non-mutating
      const dryRun = await applyModuleMigrations(
        dbClient,
        [{ moduleName: "restaurant", migrations: restaurantMigrations }],
        { dryRun: true },
      );
      expect(dryRun.dryRun).toBe(true);
      expect(dryRun.applied).toHaveLength(1);
      const afterDryRun = await dbClient.pool.query(
        `SELECT to_regclass('zay_module_migrations') AS tbl`,
      );
      expect((afterDryRun.rows[0] as { tbl: string | null }).tbl).toBeNull();

      // 3. Explicit migration creates tables & records checksum
      const applied = await applyModuleMigrations(dbClient, [
        { moduleName: "restaurant", migrations: restaurantMigrations },
      ]);
      expect(applied.applied).toHaveLength(1);
      expect(applied.applied[0]?.checksum).toMatch(/^[a-f0-9]{64}$/);

      // Re-running identical migration skips cleanly
      const rerun = await applyModuleMigrations(dbClient, [
        { moduleName: "restaurant", migrations: restaurantMigrations },
      ]);
      expect(rerun.applied).toHaveLength(0);
      expect(rerun.skipped).toHaveLength(1);

      // Tampering with historical migration SQL must fail checksum check
      await expect(
        applyModuleMigrations(dbClient, [
          {
            moduleName: "restaurant",
            migrations: [
              {
                id: "0001_restaurant_init",
                upSql: "CREATE TABLE mod_restaurant_tampered (id TEXT);",
              },
            ],
          },
        ]),
      ).rejects.toThrow(/Migration checksum mismatch/);

      // 4. RBAC enforcement on Admin route
      const unauthRes = await kernel.app.request("/admin/restaurant/tables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "t1", code: "A1", seats: 4 }),
      });
      expect(unauthRes.status).toBe(401);

      const viewerRes = await kernel.app.request("/admin/restaurant/tables", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-zay-role": "viewer",
        },
        body: JSON.stringify({ id: "t1", code: "A1", seats: 4 }),
      });
      expect(viewerRes.status).toBe(403);

      // 5. Real PostgreSQL persistence through Admin + Store HTTP routes
      const createRes = await kernel.app.request("/admin/restaurant/tables", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-zay-role": "super_admin",
        },
        body: JSON.stringify({ id: "t1", code: "A1", seats: 4 }),
      });
      expect(createRes.status).toBe(201);

      const reserveRes = await kernel.app.request("/store/restaurant/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "r1",
          tableId: "t1",
          guestName: "Suzy",
          partySize: 4,
        }),
      });
      expect(reserveRes.status).toBe(201);

      const persistedRows = await dbClient.pool.query(
        `SELECT id, table_id, guest_name, party_size FROM mod_restaurant_reservations WHERE id = $1`,
        ["r1"],
      );
      expect(persistedRows.rows).toEqual([
        { id: "r1", table_id: "t1", guest_name: "Suzy", party_size: 4 },
      ]);

      // 6. Real database transaction rollback test (insert inside tx, then abort)
      type TestTxClient = { query: (sql: string, params?: unknown[]) => Promise<unknown> };
      const origSvc = kernel.moduleServices.get<PersistentRestaurantService>("restaurant.service");
      expect(origSvc).toBeDefined();
      const capturedDb = (
        origSvc as unknown as {
          db: { transaction: (fn: (tx: TestTxClient) => Promise<void>) => Promise<void> };
        }
      ).db;

      await expect(
        capturedDb.transaction(async (tx: TestTxClient) => {
          await tx.query(
            `INSERT INTO mod_restaurant_reservations (id, table_id, guest_name, party_size) VALUES ($1, $2, $3, $4)`,
            ["r_abort", "t1", "AbortedGuest", 2],
          );

          throw new Error("Simulated failure mid-transaction");
        }),
      ).rejects.toThrow(/Simulated failure mid-transaction/);

      const abortedRows = await dbClient.pool.query(
        `SELECT id FROM mod_restaurant_reservations WHERE id = $1`,
        ["r_abort"],
      );
      expect(abortedRows.rows).toHaveLength(0);
    } finally {
      await kernel.shutdown();
      await dbClient.close();
    }
  });
});
