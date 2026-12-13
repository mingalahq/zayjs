import { describe, expect, it } from "vitest";
import {
  createScopedTableAccess,
  ModuleDatabaseIsolationError,
  type ModuleDatabaseScope,
  validateModuleSqlScope,
} from "#kernel/module-db-guard";

const restaurantScope: ModuleDatabaseScope = {
  moduleName: "restaurant",
  tablePrefix: "mod_restaurant_",
  ownedTables: ["mod_restaurant_tables", "mod_restaurant_bookings"],
  trustLevel: "scoped",
  readAccess: [],
};

describe("Module Database Isolation Guard", () => {
  it("allows CRUD and CTEs against module-owned tables", () => {
    expect(() =>
      validateModuleSqlScope(
        "SELECT * FROM mod_restaurant_tables WHERE status = $1",
        restaurantScope,
      ),
    ).not.toThrow();

    expect(() =>
      validateModuleSqlScope(
        "INSERT INTO mod_restaurant_bookings (id, name) VALUES ($1, 'DROP TABLE products')",
        restaurantScope,
      ),
    ).not.toThrow();

    expect(() =>
      validateModuleSqlScope(
        "WITH active_tables AS (SELECT id FROM mod_restaurant_tables) SELECT * FROM active_tables",
        restaurantScope,
      ),
    ).not.toThrow();
  });

  it("blocks scoped modules from reading or mutating tables outside ownership", () => {
    expect(() => validateModuleSqlScope("SELECT * FROM products", restaurantScope)).toThrow(
      ModuleDatabaseIsolationError,
    );

    expect(() =>
      validateModuleSqlScope(
        "SELECT b.* FROM mod_restaurant_bookings b JOIN orders o ON b.order_id = o.id",
        restaurantScope,
      ),
    ).toThrow(ModuleDatabaseIsolationError);

    expect(() =>
      validateModuleSqlScope("DELETE FROM auth_users WHERE id = $1", restaurantScope),
    ).toThrow(ModuleDatabaseIsolationError);

    expect(() =>
      validateModuleSqlScope("UPDATE products SET title = 'hacked'", restaurantScope),
    ).toThrow(ModuleDatabaseIsolationError);

    expect(() => validateModuleSqlScope("DROP TABLE orders", restaurantScope)).toThrow(
      ModuleDatabaseIsolationError,
    );
  });

  it("blocks multi-statement SQL injection and privileged session commands", () => {
    expect(() =>
      validateModuleSqlScope(
        "SELECT * FROM mod_restaurant_tables; DROP TABLE products",
        restaurantScope,
      ),
    ).toThrow(ModuleDatabaseIsolationError);

    expect(() => validateModuleSqlScope("SET ROLE postgres", restaurantScope)).toThrow(
      ModuleDatabaseIsolationError,
    );
  });

  it("honors explicit manifest.readAccess for SELECT while still blocking writes", () => {
    const scopeWithRead: ModuleDatabaseScope = {
      ...restaurantScope,
      readAccess: ["products"],
    };

    expect(() =>
      validateModuleSqlScope("SELECT id, title FROM products WHERE status = $1", scopeWithRead),
    ).not.toThrow();

    expect(() =>
      validateModuleSqlScope("UPDATE products SET status = 'draft'", scopeWithRead),
    ).toThrow(ModuleDatabaseIsolationError);
  });

  it("allows cross-module SELECT for trusted modules while blocking cross-module DDL/writes", () => {
    const trustedScope: ModuleDatabaseScope = {
      ...restaurantScope,
      trustLevel: "trusted",
    };

    expect(() =>
      validateModuleSqlScope("SELECT id FROM orders LIMIT 5", trustedScope),
    ).not.toThrow();

    expect(() => validateModuleSqlScope("TRUNCATE TABLE orders", trustedScope)).toThrow(
      ModuleDatabaseIsolationError,
    );
  });

  it("provides typed scoped table CRUD and rejects non-owned tables", async () => {
    const executed: Array<{ sql: string; params?: unknown[] }> = [];
    const fakeExecutor = {
      async query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> {
        validateModuleSqlScope(sql, restaurantScope);
        executed.push({ sql, params });

        return { rows: [{ id: "tbl_1", name: "Patio 1" }] as T[] };
      },
    };

    expect(() => createScopedTableAccess(fakeExecutor, "products", restaurantScope)).toThrow(
      ModuleDatabaseIsolationError,
    );

    const tables = createScopedTableAccess<{ id: string; name: string }>(
      fakeExecutor,
      "mod_restaurant_tables",
      restaurantScope,
    );

    const created = await tables.insert({ id: "tbl_1", name: "Patio 1" });
    expect(created.id).toBe("tbl_1");

    const found = await tables.findById("tbl_1");
    expect(found?.name).toBe("Patio 1");

    const list = await tables.findMany({
      where: { status: "open" },
      orderBy: { column: "name", direction: "asc" },
      limit: 10,
      offset: 0,
    });
    expect(list).toHaveLength(1);

    const updated = await tables.updateById("tbl_1", { name: "Patio 2" });
    expect(updated).not.toBeNull();

    const deleted = await tables.deleteById("tbl_1");
    expect(deleted).toBe(true);
    expect(executed).toHaveLength(5);
  });
});
