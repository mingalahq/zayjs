import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import type { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CheckConstraintViolationError,
  createDbClient,
  generateEntityId,
  withPersistenceErrors,
  type ZayDbClient,
} from "../src/index.js";
import {
  allCoreTables,
  inventoryLevels,
  PostgresInventoryRepository,
  reservationItems,
} from "../src/internal.js";

const MIGRATIONS_DIR = fileURLToPath(new URL("../drizzle", import.meta.url));
const DATABASE_URL = process.env.DATABASE_URL;

type Db = ZayDbClient<Record<string, unknown>>["db"];

async function connectPglite(): Promise<{ db: Db; close: () => Promise<void> }> {
  const pg = new PGlite();
  const db = drizzle(pg, { schema: allCoreTables });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });

  return { db: db as unknown as Db, close: () => pg.close() };
}

async function connectPostgres(): Promise<{ db: Db; close: () => Promise<void> }> {
  const client = createDbClient(DATABASE_URL!);
  await migratePg(client.db as unknown as ReturnType<typeof drizzlePg>, {
    migrationsFolder: MIGRATIONS_DIR,
  });

  return { db: client.db as unknown as Db, close: () => client.close() };
}

function defineInventorySuite(connect: () => Promise<{ db: Db; close: () => Promise<void> }>) {
  let db: Db;
  let close: () => Promise<void>;
  let repo: PostgresInventoryRepository;

  beforeAll(async () => {
    ({ db, close } = await connect());
    repo = new PostgresInventoryRepository(db);
  });

  afterAll(async () => {
    await close();
  });

  async function createStockedItem(stockedQuantity: number) {
    const item = await repo.createItem({ sku: generateEntityId("sku"), title: "Item" });
    const locationId = generateEntityId("sloc");
    await repo.upsertLevel(item.id, { locationId, stockedQuantity });

    return { itemId: item.id, locationId, lineItemId: generateEntityId("li") };
  }

  type Stocked = Awaited<ReturnType<typeof createStockedItem>>;

  async function readLevel({ itemId, locationId }: Stocked) {
    const rows = await db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.inventoryItemId, itemId));

    return rows.find((row) => row.locationId === locationId);
  }

  function reserve(target: Stocked, quantity: number, allowBackorder = false) {
    return repo.createReservation({
      inventoryItemId: target.itemId,
      locationId: target.locationId,
      lineItemId: target.lineItemId,
      quantity,
      allowBackorder,
    });
  }

  function shipment(target: Stocked, quantity: number, shipmentId = generateEntityId("ful")) {
    return {
      shipmentId,
      locationId: target.locationId,
      lines: [{ lineItemId: target.lineItemId, inventoryItemId: target.itemId, quantity }],
    };
  }

  it("decrements stock once when the same shipment is committed concurrently", async () => {
    const target = await createStockedItem(10);
    await reserve(target, 3);
    const input = shipment(target, 3);

    const results = await Promise.all(Array.from({ length: 8 }, () => repo.commitShipment(input)));

    expect(results.filter((result) => result.committed)).toHaveLength(1);

    for (const result of results) {
      expect(result.records).toEqual(results[0]?.records);
      expect(result.records).toHaveLength(1);
    }

    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 7, reservedQuantity: 0 });
  });

  it("commits distinct shipments of one line independently", async () => {
    const target = await createStockedItem(10);
    await reserve(target, 5);

    const results = await Promise.all([
      repo.commitShipment(shipment(target, 2)),
      repo.commitShipment(shipment(target, 3)),
    ]);

    expect(results.every((result) => result.committed)).toBe(true);
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 5, reservedQuantity: 0 });
  });

  it("does not deadlock when shipments list the same items in opposite order", async () => {
    const a = await createStockedItem(20);
    const b = await createStockedItem(20);
    b.locationId = a.locationId;
    await repo.upsertLevel(b.itemId, { locationId: a.locationId, stockedQuantity: 20 });
    const lines = [a, b].map((target) => ({
      lineItemId: target.lineItemId,
      inventoryItemId: target.itemId,
      quantity: 1,
    }));

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        repo.commitShipment({
          shipmentId: generateEntityId("ful"),
          locationId: a.locationId,
          lines: index % 2 === 0 ? lines : [...lines].reverse(),
        }),
      ),
    );

    expect(results.every((result) => result.committed)).toBe(true);
    expect((await readLevel(a))?.stockedQuantity).toBe(10);
    expect((await readLevel(b))?.stockedQuantity).toBe(10);
  });

  it("restores once under concurrent calls and allows the shipment to be committed again", async () => {
    const target = await createStockedItem(10);
    await reserve(target, 3);
    const input = shipment(target, 3);
    await repo.commitShipment(input);

    const restored = await Promise.all([
      repo.restoreShipment(input.shipmentId),
      repo.restoreShipment(input.shipmentId),
      repo.restoreShipment(input.shipmentId),
    ]);

    expect(restored.filter(Boolean)).toHaveLength(1);
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 10, reservedQuantity: 3 });

    const recommitted = await repo.commitShipment(input);
    expect(recommitted.committed).toBe(true);
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 7, reservedQuantity: 0 });
  });

  it("restores only the stock a backordered shipment removed", async () => {
    const target = await createStockedItem(2);
    await reserve(target, 5, true);
    const input = shipment(target, 5);

    const { records } = await repo.commitShipment(input);
    expect(records).toEqual([
      expect.objectContaining({ quantity: 5, consumedFromReservation: 5, stockDecremented: 2 }),
    ]);
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 0, reservedQuantity: 0 });

    await repo.restoreShipment(input.shipmentId);
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 2, reservedQuantity: 5 });
  });

  it("rolls back the ledger and every line when one line fails", async () => {
    const target = await createStockedItem(10);
    await reserve(target, 3);
    const input = shipment(target, 3);
    const failing = {
      ...input,
      lines: [...input.lines, { ...input.lines[0]!, lineItemId: "li_bad", quantity: 0.5 }],
    };

    await expect(repo.commitShipment(failing)).rejects.toThrow();
    expect(await repo.findShipmentCommitment(input.shipmentId)).toBeNull();
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 10, reservedQuantity: 3 });
  });

  it("restores shipments committed before the ledger existed at most once", async () => {
    const target = await createStockedItem(7);
    const shipmentId = generateEntityId("ful");
    const legacy = [
      {
        inventoryItemId: target.itemId,
        locationId: target.locationId,
        lineItemId: target.lineItemId,
        quantity: 3,
        consumedFromReservation: 3,
      },
    ];

    expect(await repo.restoreShipment(shipmentId, legacy)).toBe(true);
    expect(await repo.restoreShipment(shipmentId, legacy)).toBe(false);
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 10, reservedQuantity: 3 });
  });

  it("recreates a missing level and keeps a soft-deleted level deleted on restore", async () => {
    const missing = await createStockedItem(5);
    const retired = await createStockedItem(5);
    const shipments = [missing, retired].map((target) => shipment(target, 2));

    for (const [index, target] of [missing, retired].entries()) {
      await reserve(target, 2);
      await repo.commitShipment(shipments[index]!);
    }

    await db.delete(inventoryLevels).where(eq(inventoryLevels.inventoryItemId, missing.itemId));
    await db
      .update(inventoryLevels)
      .set({ deletedAt: new Date() })
      .where(eq(inventoryLevels.inventoryItemId, retired.itemId));

    for (const { shipmentId } of shipments) {
      expect(await repo.restoreShipment(shipmentId)).toBe(true);
    }

    expect(await readLevel(missing)).toMatchObject({
      stockedQuantity: 2,
      reservedQuantity: 2,
      deletedAt: null,
    });
    const retiredLevel = await readLevel(retired);
    expect(retiredLevel).toMatchObject({ stockedQuantity: 5, reservedQuantity: 2 });
    expect(retiredLevel?.deletedAt).toBeInstanceOf(Date);
  });

  it("does not deadlock when a reservation is released while its shipment commits", async () => {
    const targets = await Promise.all(Array.from({ length: 30 }, () => createStockedItem(10)));

    const outcomes = await Promise.allSettled(
      targets.flatMap((target) => [
        reserve(target, 3).then((reservation) =>
          Promise.all([
            repo.commitShipment(shipment(target, 3)),
            repo.deleteReservation(reservation.id),
          ]),
        ),
      ]),
    );

    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toEqual([]);

    for (const target of targets) {
      expect(await readLevel(target)).toMatchObject({ stockedQuantity: 7, reservedQuantity: 0 });
    }
  });

  it("changes only the quantities an upsert provides", async () => {
    const target = await createStockedItem(8);
    const { itemId, locationId } = target;

    await repo.upsertLevel(itemId, { locationId, incomingQuantity: 4 });
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 8, incomingQuantity: 4 });

    await repo.upsertLevel(itemId, { locationId, stockedQuantity: 9 });
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 9, incomingQuantity: 4 });
  });

  it("creates one level when the same location is upserted concurrently", async () => {
    const item = await repo.createItem({ sku: generateEntityId("sku"), title: "Item" });
    const locationId = generateEntityId("sloc");

    const levels = await Promise.all(
      Array.from({ length: 5 }, () =>
        repo.upsertLevel(item.id, { locationId, stockedQuantity: 6 }),
      ),
    );

    expect(new Set(levels.map((level) => level.id)).size).toBe(1);
  });

  it("adds every concurrent restock when the level is missing or deleted", async () => {
    const missing = await createStockedItem(5);
    const retired = await createStockedItem(5);
    await db.delete(inventoryLevels).where(eq(inventoryLevels.inventoryItemId, missing.itemId));
    await db
      .update(inventoryLevels)
      .set({ deletedAt: new Date() })
      .where(eq(inventoryLevels.inventoryItemId, retired.itemId));

    await Promise.all(
      [missing, retired].flatMap(({ itemId, locationId }) => [
        repo.restockLevel(itemId, locationId, 2),
        repo.restockLevel(itemId, locationId, 3),
      ]),
    );

    expect(await readLevel(missing)).toMatchObject({ stockedQuantity: 5, deletedAt: null });
    expect(await readLevel(retired)).toMatchObject({ stockedQuantity: 10, deletedAt: null });
  });

  it("rejects invalid quantities in the database but allows backordered reservations", async () => {
    const target = await createStockedItem(1);
    const where = eq(inventoryLevels.inventoryItemId, target.itemId);

    for (const values of [
      { stockedQuantity: -1 },
      { reservedQuantity: -1 },
      { incomingQuantity: -1 },
    ]) {
      await expect(
        withPersistenceErrors(() => db.update(inventoryLevels).set(values).where(where)),
      ).rejects.toBeInstanceOf(CheckConstraintViolationError);
    }

    await expect(
      withPersistenceErrors(() =>
        db.insert(reservationItems).values({
          id: generateEntityId("resitem"),
          inventoryItemId: target.itemId,
          locationId: target.locationId,
          quantity: 0,
        }),
      ),
    ).rejects.toBeInstanceOf(CheckConstraintViolationError);

    await reserve(target, 4, true);
    expect(await readLevel(target)).toMatchObject({ stockedQuantity: 1, reservedQuantity: 4 });
  });
}

describe("inventory reliability (PGlite)", () => {
  defineInventorySuite(connectPglite);
});

describe.skipIf(!DATABASE_URL)("inventory reliability (PostgreSQL)", () => {
  defineInventorySuite(connectPostgres);
});
