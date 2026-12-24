import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ZayDbClient } from "../src/index.js";
import { ForeignKeyViolationError, UniqueConstraintViolationError } from "../src/index.js";
import {
  allCoreTables,
  createDrizzleRemoteQueryAdapter,
  inventoryItems,
  orderEvents,
  orderItems,
  orders,
  PostgresCustomerRepository,
  PostgresIdempotencyRepository,
  PostgresInventoryRepository,
  PostgresOrderRepository,
  PostgresProductRepository,
  PostgresPromotionRepository,
  PostgresRegionRepository,
  PostgresStockLocationRepository,
  PostgresTaxRepository,
  products,
  stockLocations,
} from "../src/internal.js";
import { matchesFilters } from "../src/links/remote-query-filters.js";

const MIGRATIONS_DIR = fileURLToPath(new URL("../drizzle", import.meta.url));

async function createIsolatedDb() {
  const pg = new PGlite();
  const db = drizzle(pg, { schema: allCoreTables }) as unknown as ZayDbClient<
    Record<string, unknown>
  >["db"];
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });

  return { pg, db };
}

describe("Postgres repositories integration (PGlite)", () => {
  let pg: PGlite;
  let db: ZayDbClient<Record<string, unknown>>["db"];

  beforeAll(async () => {
    const setup = await createIsolatedDb();
    pg = setup.pg;
    db = setup.db;
  });

  afterAll(async () => {
    await pg.close();
  });

  it("enforces database constraints (NOT NULL and UNIQUE) and cascades order deletes", async () => {
    const regionRepo = new PostgresRegionRepository(db);
    const orderRepo = new PostgresOrderRepository(db);
    const promoRepo = new PostgresPromotionRepository(db);

    const region = await regionRepo.create({
      name: "US East",
      currencyCode: "usd",
      countries: [{ iso2: "us", iso3: "usa", name: "United States" }],
    });
    expect(region.currencyCode).toBe("usd");

    // UNIQUE constraint on promotion code maps to a typed persistence error
    await promoRepo.create({
      code: "UNIQUE10",
      type: "standard",
      valueType: "percentage",
      value: 10,
      status: "active",
    });

    const duplicateError = await promoRepo
      .create({
        code: "UNIQUE10",
        type: "standard",
        valueType: "percentage",
        value: 20,
        status: "active",
      })
      .catch((error: unknown) => error);

    expect(duplicateError).toBeInstanceOf(UniqueConstraintViolationError);

    if (!(duplicateError instanceof UniqueConstraintViolationError)) {
      throw new Error("expected a UniqueConstraintViolationError for a duplicate promotion code");
    }

    expect(duplicateError.code).toBe("23505");
    expect(duplicateError.table).toBe("promotion");

    // NOT NULL constraint on orders.currency_code
    await expect(
      pg.query(`INSERT INTO "order" (id, region_id) VALUES ('ord_bad', $1)`, [region.id]),
    ).rejects.toThrow();

    // Order CRUD + FK cascade delete
    const createdOrder = await orderRepo.create({
      regionId: region.id,
      currencyCode: "usd",
      subtotal: 2000,
      discountTotal: 0,
      shippingTotal: 500,
      taxTotal: 0,
      total: 2500,
      items: [
        {
          productId: "prod_1",
          variantId: "var_1",
          title: "Classic Tee",
          unitPrice: 1000,
          quantity: 2,
          subtotal: 2000,
        },
      ],
    });
    await orderRepo.addEvent(createdOrder.id, {
      type: "order.placed",
      message: "Order created",
    });

    const loaded = await orderRepo.findById(createdOrder.id);
    expect(loaded?.items).toHaveLength(1);

    // Deleting parent order cascades to order_item and order_event
    await db.delete(orders).where(eq(orders.id, createdOrder.id));
    const remainingItems = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, createdOrder.id));
    const remainingEvents = await db
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, createdOrder.id));

    expect(remainingItems).toHaveLength(0);
    expect(remainingEvents).toHaveLength(0);
  });

  it("returns customer order events with stable server-side pagination", async () => {
    const regionRepo = new PostgresRegionRepository(db);
    const orderRepo = new PostgresOrderRepository(db);
    const region = await regionRepo.create({
      name: "Customer Activity Region",
      currencyCode: "usd",
      countries: [{ iso2: "us", iso3: "usa", name: "United States" }],
    });

    const firstOrder = await orderRepo.create({
      regionId: region.id,
      customerId: "cus_activity",
      currencyCode: "usd",
      subtotal: 100,
      discountTotal: 0,
      shippingTotal: 0,
      taxTotal: 0,
      total: 100,
      items: [],
    });
    const secondOrder = await orderRepo.create({
      regionId: region.id,
      customerId: "cus_activity",
      currencyCode: "usd",
      subtotal: 200,
      discountTotal: 0,
      shippingTotal: 0,
      taxTotal: 0,
      total: 200,
      items: [],
    });
    const unrelatedOrder = await orderRepo.create({
      regionId: region.id,
      customerId: "cus_other",
      currencyCode: "usd",
      subtotal: 300,
      discountTotal: 0,
      shippingTotal: 0,
      taxTotal: 0,
      total: 300,
      items: [],
    });

    const olderEvent = await orderRepo.addEvent(firstOrder.id, {
      type: "order.placed",
      message: "Earlier customer event",
    });
    const newerEvent = await orderRepo.addEvent(secondOrder.id, {
      type: "payment.captured",
      message: "Later customer event",
    });
    await orderRepo.addEvent(unrelatedOrder.id, {
      type: "order.placed",
      message: "Other customer's event",
    });

    await db
      .update(orderEvents)
      .set({ createdAt: new Date("2026-12-19T10:00:00.000Z") })
      .where(eq(orderEvents.id, olderEvent.id));
    await db
      .update(orderEvents)
      .set({ createdAt: new Date("2026-12-19T11:00:00.000Z") })
      .where(eq(orderEvents.id, newerEvent.id));

    const firstPage = await orderRepo.listCustomerEvents("cus_activity", {
      limit: 1,
      offset: 0,
    });
    const secondPage = await orderRepo.listCustomerEvents("cus_activity", {
      limit: 1,
      offset: 1,
    });

    expect(firstPage.count).toBe(2);
    expect(firstPage.events.map((event) => event.id)).toEqual([newerEvent.id]);
    expect(secondPage.events.map((event) => event.id)).toEqual([olderEvent.id]);
  });

  it("normalises duplicate writes across product, inventory, and customer repositories", async () => {
    const productRepo = new PostgresProductRepository(db);
    const inventoryRepo = new PostgresInventoryRepository(db);
    const customerRepo = new PostgresCustomerRepository(db);

    await productRepo.create({ title: "Classic Tee", handle: "classic-tee" });
    await expect(
      productRepo.create({ title: "Duplicate Tee", handle: "classic-tee" }),
    ).rejects.toBeInstanceOf(UniqueConstraintViolationError);

    await inventoryRepo.createItem({ sku: "DUP-SKU-001", title: "First Item" });
    await expect(
      inventoryRepo.createItem({ sku: "DUP-SKU-001", title: "Second Item" }),
    ).rejects.toMatchObject({ code: "23505" });

    await customerRepo.createGroup({ name: "VIP" });
    await expect(customerRepo.createGroup({ name: "VIP" })).rejects.toBeInstanceOf(
      UniqueConstraintViolationError,
    );
  });

  it("rolls back failed transactions and commits successful transactions", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(stockLocations).values({
          id: "sloc_rollback",
          name: "Rollback Warehouse",
        });

        throw new Error("Simulated failure");
      }),
    ).rejects.toThrow("Simulated failure");

    const rolledBack = await db
      .select()
      .from(stockLocations)
      .where(eq(stockLocations.id, "sloc_rollback"));
    expect(rolledBack).toHaveLength(0);

    await db.transaction(async (tx) => {
      await tx.insert(stockLocations).values({
        id: "sloc_commit",
        name: "Committed Warehouse",
      });
    });

    const committed = await db
      .select()
      .from(stockLocations)
      .where(eq(stockLocations.id, "sloc_commit"));
    expect(committed).toHaveLength(1);
  });

  it("prevents concurrent inventory oversell and commits shipment stock atomically", async () => {
    const locationRepo = new PostgresStockLocationRepository(db);
    const inventoryRepo = new PostgresInventoryRepository(db);

    const loc = await locationRepo.create({ name: "Yangon Warehouse" });
    const item = await inventoryRepo.createItem({
      sku: "CONC-SKU-001",
      title: "Limited Sneaker",
      requiresShipping: true,
    });
    await inventoryRepo.upsertLevel(item.id, {
      locationId: loc.id,
      stockedQuantity: 5,
    });

    const results = await Promise.allSettled([
      inventoryRepo.allocateAndReserve([
        {
          inventoryItemId: item.id,
          lineItemId: "li_conc_1",
          quantity: 4,
          candidateLocationIds: [loc.id],
          allowBackorder: false,
        },
      ]),
      inventoryRepo.allocateAndReserve([
        {
          inventoryItemId: item.id,
          lineItemId: "li_conc_2",
          quantity: 4,
          candidateLocationIds: [loc.id],
          allowBackorder: false,
        },
      ]),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const reservations = await inventoryRepo.listReservations({ inventoryItemId: item.id });
    expect(reservations).toHaveLength(1);
    expect(reservations[0]?.quantity).toBe(4);

    // Commit shipment stock for 4 units
    await inventoryRepo.commitShipment({
      shipmentId: "ful_conc_1",
      locationId: loc.id,
      lines: [
        {
          lineItemId: reservations[0]?.lineItemId ?? "",
          inventoryItemId: item.id,
          quantity: 4,
        },
      ],
    });
    const committed = await inventoryRepo.findItemById(item.id);
    expect(committed?.levels[0]?.stockedQuantity).toBe(1);
    expect(committed?.levels[0]?.reservedQuantity).toBe(0);
    expect(committed?.levels[0]?.availableQuantity).toBe(1);
  });

  it("handles empty $in, escaped $contains wildcards, and fractional pagination in DrizzleRemoteQueryAdapter", async () => {
    const productRepo = new PostgresProductRepository(db);
    await productRepo.create({
      title: "50% Off Tee",
      handle: "fifty-percent-tee",
      status: "published",
    });
    await productRepo.create({
      title: "500 Cotton Tee",
      handle: "five-hundred-tee",
      status: "published",
    });

    const adapter = createDrizzleRemoteQueryAdapter({
      db,
      table: products,
      module: "product",
      entity: "product",
      idColumn: products.id,
      columns: {
        id: products.id,
        title: products.title,
        handle: products.handle,
        status: products.status,
      },
    });

    // Empty $in must return 0 rows (matching in-memory semantics)
    expect(await adapter.findAll({ status: { $in: [] } })).toEqual([]);
    expect(await adapter.count?.({ status: { $in: [] } })).toBe(0);

    // $contains must escape literal % wildcards
    const percentMatches = await adapter.findAll({ title: { $contains: "50%" } });
    expect(percentMatches.map((r) => r.handle)).toEqual(["fifty-percent-tee"]);

    // Fractional limit/offset must truncate cleanly without PostgreSQL syntax errors
    const paged = await adapter.query?.({
      sort: { handle: "asc" },
      pagination: { limit: 1.9, offset: 0.7 },
    });
    expect(paged).toHaveLength(1);
  });

  it("evaluates null-sensitive operators the same way in SQL and in memory", async () => {
    const inventoryRepo = new PostgresInventoryRepository(db);
    const titles = ["null-op a", "null-op b", null];

    for (const [index, title] of titles.entries()) {
      await inventoryRepo.createItem({ sku: `NULL-OP-${index}`, title });
    }

    const adapter = createDrizzleRemoteQueryAdapter({
      db,
      table: inventoryItems,
      module: "inventory",
      entity: "inventory_item",
      idColumn: inventoryItems.id,
      columns: { sku: inventoryItems.sku, title: inventoryItems.title },
    });
    const rows = await adapter.findAll({ sku: { $contains: "NULL-OP-" } });
    const conditions = [
      { $ne: "null-op a" },
      { $ne: null },
      { $in: ["null-op a", null] },
      { $in: [null] },
      { $nin: ["null-op a"] },
      { $nin: ["null-op a", null] },
      { $nin: [null] },
      { $nin: [] },
    ];

    for (const title of conditions) {
      const filters = { sku: { $contains: "NULL-OP-" }, title };
      const fromSql = await adapter.findAll(filters);
      const inMemory = rows.filter((row) => matchesFilters(row, filters));

      expect(fromSql.map((row) => row.sku).sort(), JSON.stringify(title)).toEqual(
        inMemory.map((row) => row.sku).sort(),
      );
    }
  });

  it("maps tax rate FK violations to ForeignKeyViolationError and supports per-key idempotency expiry & purgeExpired", async () => {
    const taxRepo = new PostgresTaxRepository(db);
    await expect(
      taxRepo.createRate("txreg_missing", { name: "VAT", rate: 5 }),
    ).rejects.toBeInstanceOf(ForeignKeyViolationError);

    const idemRepo = new PostgresIdempotencyRepository(db);
    const expired = await idemRepo.acquire({
      key: "idem_expired_1",
      method: "POST",
      path: "/store/carts/c1/complete",
      requestHash: "h1",
      ttlMs: -1_000,
    });
    expect(expired.state).toBe("acquired");

    // Re-acquiring the expired key succeeds and replaces it
    const reacquired = await idemRepo.acquire({
      key: "idem_expired_1",
      method: "POST",
      path: "/store/carts/c1/complete",
      requestHash: "h2",
      ttlMs: -1_000,
    });
    expect(reacquired.state).toBe("acquired");

    // Explicit purgeExpired cleans up expired rows
    const purged = await idemRepo.purgeExpired();
    expect(purged).toBeGreaterThanOrEqual(1);
  });
});
