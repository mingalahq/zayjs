import type {
  CreateInventoryItemInput,
  CreateReservationInput,
  InventoryItemDTO,
  InventoryLevelDTO,
  ReservationItemDTO,
  UpsertInventoryLevelInput,
} from "@zay/types";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import {
  inventoryItems,
  inventoryLevels,
  inventoryShipmentCommitments,
  reservationItems,
  type ShipmentCommitmentRecord,
} from "../schemas/inventory.js";

export interface CommitShipmentInput {
  /** Idempotency key: stock is committed at most once per shipment. */
  shipmentId: string;
  /** Preferred location, and the fallback for units without a reservation. */
  locationId: string | null;
  lines: Array<{ lineItemId: string; inventoryItemId: string | null; quantity: number }>;
}

export interface CommitShipmentResult {
  /** `false` when the shipment was already committed by an earlier call. */
  committed: boolean;
  records: ShipmentCommitmentRecord[];
}

export interface ShipmentCommitment {
  status: "committed" | "restored";
  records: ShipmentCommitmentRecord[];
}

export interface AllocateReservationItemInput {
  inventoryItemId: string;
  candidateLocationIds: string[];
  quantity: number;
  lineItemId?: string | null;
  allowBackorder?: boolean;
  description?: string;
}

export interface InventoryRepository {
  listItems(): Promise<InventoryItemDTO[]>;
  listItemsPaginated(params: {
    q?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: InventoryItemDTO[]; count: number }>;
  findItemById(id: string): Promise<InventoryItemDTO | null>;
  findItemsByIds(ids: string[]): Promise<InventoryItemDTO[]>;
  createItem(input: CreateInventoryItemInput): Promise<InventoryItemDTO>;
  deleteItem(id: string): Promise<boolean>;
  upsertLevel(
    inventoryItemId: string,
    input: UpsertInventoryLevelInput,
  ): Promise<InventoryLevelDTO>;
  adjustLevel(
    inventoryItemId: string,
    locationId: string,
    delta: number,
  ): Promise<InventoryLevelDTO | null>;
  /** Adds returned units, creating or reactivating the level when needed. */
  restockLevel(
    inventoryItemId: string,
    locationId: string,
    quantity: number,
  ): Promise<InventoryLevelDTO>;
  listReservations(filters?: {
    inventoryItemId?: string;
    lineItemId?: string;
  }): Promise<ReservationItemDTO[]>;
  createReservation(input: CreateReservationInput): Promise<ReservationItemDTO>;
  allocateAndReserve(inputs: AllocateReservationItemInput[]): Promise<ReservationItemDTO[]>;
  rebindReservationLineItem(reservationId: string, lineItemId: string): Promise<void>;
  deleteReservation(id: string): Promise<boolean>;
  findShipmentCommitment(shipmentId: string): Promise<ShipmentCommitment | null>;
  commitShipment(input: CommitShipmentInput): Promise<CommitShipmentResult>;
  restoreShipment(shipmentId: string, legacyRecords?: ShipmentCommitmentRecord[]): Promise<boolean>;
}

type InventoryExecutor = Pick<
  NodePgDatabase<Record<string, unknown>>,
  "select" | "insert" | "update"
>;

interface StockMovementInput {
  inventoryItemId: string;
  locationId: string;
  lineItemId: string;
  quantity: number;
}

interface PlannedReservationSplit {
  inventoryItemId: string;
  locationId: string;
  quantity: number;
  lineItemId?: string | null;
  allowBackorder: boolean;
  description?: string;
}

export class InsufficientInventoryError extends Error {
  readonly inventoryItemId: string;
  readonly locationId: string;
  readonly requested: number;
  readonly available: number;

  constructor(params: {
    inventoryItemId: string;
    locationId: string;
    requested: number;
    available: number;
  }) {
    super(
      `Insufficient inventory for item "${params.inventoryItemId}" at location "${params.locationId}": requested ${params.requested}, available ${params.available}`,
    );
    this.name = "InsufficientInventoryError";
    this.inventoryItemId = params.inventoryItemId;
    this.locationId = params.locationId;
    this.requested = params.requested;
    this.available = params.available;
  }
}

function getStockKey(itemId: string, locationId: string): string {
  return `${itemId}::${locationId}`;
}

function takeSplitAllocations(
  req: AllocateReservationItemInput,
  availableMap: Map<string, number>,
): PlannedReservationSplit[] {
  const splits: PlannedReservationSplit[] = [];
  let remaining = req.quantity;

  for (const locId of req.candidateLocationIds) {
    if (remaining <= 0) {
      break;
    }

    const key = getStockKey(req.inventoryItemId, locId);
    const avail = Math.max(0, availableMap.get(key) ?? 0);

    if (avail === 0) {
      continue;
    }

    const take = Math.min(avail, remaining);
    availableMap.set(key, avail - take);
    splits.push({
      inventoryItemId: req.inventoryItemId,
      locationId: locId,
      quantity: take,
      lineItemId: req.lineItemId,
      allowBackorder: Boolean(req.allowBackorder),
      description: req.description,
    });
    remaining -= take;
  }

  return splits;
}

function computeAllocationSplits(
  inputs: AllocateReservationItemInput[],
  availableMap: Map<string, number>,
): PlannedReservationSplit[] {
  const planned: PlannedReservationSplit[] = [];

  for (const req of inputs) {
    if (req.quantity <= 0 || req.candidateLocationIds.length === 0) {
      continue;
    }

    const fullFitLocation = req.candidateLocationIds.find(
      (locId) => (availableMap.get(getStockKey(req.inventoryItemId, locId)) ?? 0) >= req.quantity,
    );

    if (fullFitLocation) {
      const key = getStockKey(req.inventoryItemId, fullFitLocation);
      availableMap.set(key, (availableMap.get(key) ?? 0) - req.quantity);
      planned.push({
        inventoryItemId: req.inventoryItemId,
        locationId: fullFitLocation,
        quantity: req.quantity,
        lineItemId: req.lineItemId,
        allowBackorder: Boolean(req.allowBackorder),
        description: req.description,
      });
      continue;
    }

    const totalAvail = req.candidateLocationIds.reduce(
      (sum, locId) =>
        sum + Math.max(0, availableMap.get(getStockKey(req.inventoryItemId, locId)) ?? 0),
      0,
    );

    if (totalAvail >= req.quantity) {
      planned.push(...takeSplitAllocations(req, availableMap));
      continue;
    }

    const getKey = getStockKey;

    const primaryLoc = req.candidateLocationIds[0]!;
    const primaryKey = getKey(req.inventoryItemId, primaryLoc);

    if (req.allowBackorder && availableMap.has(primaryKey)) {
      availableMap.set(primaryKey, (availableMap.get(primaryKey) ?? 0) - req.quantity);
      planned.push({
        inventoryItemId: req.inventoryItemId,
        locationId: primaryLoc,
        quantity: req.quantity,
        lineItemId: req.lineItemId,
        allowBackorder: true,
        description: req.description,
      });
      continue;
    }

    throw new InsufficientInventoryError({
      inventoryItemId: req.inventoryItemId,
      locationId: primaryLoc,
      requested: req.quantity,
      available: availableMap.get(primaryKey) ?? 0,
    });
  }

  return planned;
}

function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

/** Deterministic `(inventoryItemId, locationId)` lock order shared by multi-level writes. */
function sortByLevel<T extends { inventoryItemId: string; locationId: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      compareText(a.inventoryItemId, b.inventoryItemId) || compareText(a.locationId, b.locationId),
  );
}

function toLevelDTO(row: typeof inventoryLevels.$inferSelect): InventoryLevelDTO {
  return {
    id: row.id,
    inventoryItemId: row.inventoryItemId,
    locationId: row.locationId,
    stockedQuantity: row.stockedQuantity,
    reservedQuantity: row.reservedQuantity,
    incomingQuantity: row.incomingQuantity,
    availableQuantity: row.stockedQuantity - row.reservedQuantity,
  };
}

function toReservationDTO(row: typeof reservationItems.$inferSelect): ReservationItemDTO {
  return {
    id: row.id,
    inventoryItemId: row.inventoryItemId,
    locationId: row.locationId,
    lineItemId: row.lineItemId ?? null,
    quantity: row.quantity,
    description: row.description ?? null,
    allowBackorder: row.allowBackorder,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PostgresInventoryRepository implements InventoryRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private async hydrateItems(
    rows: Array<typeof inventoryItems.$inferSelect>,
  ): Promise<InventoryItemDTO[]> {
    if (rows.length === 0) {
      return [];
    }

    const ids = rows.map((r) => r.id);
    const levelRows = await this.db
      .select()
      .from(inventoryLevels)
      .where(and(inArray(inventoryLevels.inventoryItemId, ids), isNull(inventoryLevels.deletedAt)));

    const byItem = new Map<string, InventoryLevelDTO[]>();

    for (const lvl of levelRows) {
      const list = byItem.get(lvl.inventoryItemId) ?? [];
      list.push(toLevelDTO(lvl));
      byItem.set(lvl.inventoryItemId, list);
    }

    return rows.map((r) => ({
      id: r.id,
      sku: r.sku ?? null,
      title: r.title ?? null,
      description: r.description ?? null,
      requiresShipping: r.requiresShipping,
      weight: r.weight ?? null,
      hsCode: r.hsCode ?? null,
      originCountry: r.originCountry ?? null,
      levels: byItem.get(r.id) ?? [],
      metadata: r.metadata ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async listItems(): Promise<InventoryItemDTO[]> {
    const rows = await this.db
      .select()
      .from(inventoryItems)
      .where(isNull(inventoryItems.deletedAt));

    return this.hydrateItems(rows);
  }

  async listItemsPaginated(params: {
    q?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: InventoryItemDTO[]; count: number }> {
    const conditions: SQL[] = [isNull(inventoryItems.deletedAt)];
    const trimmedQuery = params.q?.trim();

    if (trimmedQuery) {
      const pattern = `%${trimmedQuery}%`;
      const searchCond = or(
        ilike(inventoryItems.sku, pattern),
        ilike(inventoryItems.title, pattern),
      );

      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = and(...conditions);

    const [totalRows, pageRows] = await Promise.all([
      this.db.select({ value: count() }).from(inventoryItems).where(whereClause),
      this.db
        .select()
        .from(inventoryItems)
        .where(whereClause)
        .orderBy(desc(inventoryItems.createdAt), asc(inventoryItems.id))
        .limit(params.limit)
        .offset(params.offset),
    ]);

    return {
      items: await this.hydrateItems(pageRows),
      count: Number(totalRows[0]?.value ?? 0),
    };
  }

  async findItemById(id: string): Promise<InventoryItemDTO | null> {
    const rows = await this.db
      .select()
      .from(inventoryItems)
      .where(and(eq(inventoryItems.id, id), isNull(inventoryItems.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrateItems(rows);

    return hydrated[0] ?? null;
  }

  async findItemsByIds(ids: string[]): Promise<InventoryItemDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(inventoryItems)
      .where(and(inArray(inventoryItems.id, ids), isNull(inventoryItems.deletedAt)));

    return this.hydrateItems(rows);
  }

  async createItem(input: CreateInventoryItemInput): Promise<InventoryItemDTO> {
    const id = generateEntityId("iitem");
    const [inserted] = await withPersistenceErrors(() =>
      this.db
        .insert(inventoryItems)
        .values({
          id,
          sku: input.sku ?? null,
          title: input.title ?? null,
          description: input.description ?? null,
          requiresShipping: input.requiresShipping ?? true,
          weight: input.weight ?? null,
          hsCode: input.hsCode ?? null,
          originCountry: input.originCountry ?? null,
          metadata: input.metadata ?? null,
        })
        .returning(),
    );
    const hydrated = await this.hydrateItems(inserted ? [inserted] : []);

    return hydrated[0]!;
  }

  async deleteItem(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(inventoryItems)
      .where(eq(inventoryItems.id, id))
      .returning({ id: inventoryItems.id });

    return rows.length > 0;
  }

  async upsertLevel(
    inventoryItemId: string,
    input: UpsertInventoryLevelInput,
  ): Promise<InventoryLevelDTO> {
    const { locationId, stockedQuantity, incomingQuantity } = input;
    const [level] = await withPersistenceErrors(() =>
      this.db
        .insert(inventoryLevels)
        .values({
          id: generateEntityId("ilev"),
          inventoryItemId,
          locationId,
          stockedQuantity: stockedQuantity ?? 0,
          incomingQuantity: incomingQuantity ?? 0,
        })
        .onConflictDoUpdate({
          target: [inventoryLevels.inventoryItemId, inventoryLevels.locationId],
          // Drizzle skips `undefined`, so omitted quantities keep their stored value.
          set: { stockedQuantity, incomingQuantity, deletedAt: null, updatedAt: new Date() },
        })
        .returning(),
    );

    return toLevelDTO(level!);
  }

  async restockLevel(
    inventoryItemId: string,
    locationId: string,
    quantity: number,
  ): Promise<InventoryLevelDTO> {
    const [level] = await withPersistenceErrors(() =>
      this.db
        .insert(inventoryLevels)
        .values({
          id: generateEntityId("ilev"),
          inventoryItemId,
          locationId,
          stockedQuantity: quantity,
        })
        .onConflictDoUpdate({
          target: [inventoryLevels.inventoryItemId, inventoryLevels.locationId],
          set: {
            stockedQuantity: sql`${inventoryLevels.stockedQuantity} + ${quantity}`,
            deletedAt: null,
            updatedAt: new Date(),
          },
        })
        .returning(),
    );

    return toLevelDTO(level!);
  }

  async adjustLevel(
    inventoryItemId: string,
    locationId: string,
    delta: number,
  ): Promise<InventoryLevelDTO | null> {
    const rows = await this.db
      .update(inventoryLevels)
      .set({
        stockedQuantity: sql`GREATEST(0, ${inventoryLevels.stockedQuantity} + ${delta})`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(inventoryLevels.inventoryItemId, inventoryItemId),
          eq(inventoryLevels.locationId, locationId),
          isNull(inventoryLevels.deletedAt),
        ),
      )
      .returning();

    return rows[0] ? toLevelDTO(rows[0]) : null;
  }

  async listReservations(filters?: {
    inventoryItemId?: string;
    lineItemId?: string;
  }): Promise<ReservationItemDTO[]> {
    const conds = [isNull(reservationItems.deletedAt)];

    if (filters?.inventoryItemId) {
      conds.push(eq(reservationItems.inventoryItemId, filters.inventoryItemId));
    }

    if (filters?.lineItemId) {
      conds.push(eq(reservationItems.lineItemId, filters.lineItemId));
    }

    const rows = await this.db
      .select()
      .from(reservationItems)
      .where(and(...conds));

    return rows.map(toReservationDTO);
  }

  /**
   * Atomic oversell-proof reservation hold using a conditional UPDATE inside a PG transaction.
   */
  async createReservation(input: CreateReservationInput): Promise<ReservationItemDTO> {
    return this.db.transaction(async (tx) => {
      const conditions = [
        eq(inventoryLevels.inventoryItemId, input.inventoryItemId),
        eq(inventoryLevels.locationId, input.locationId),
        isNull(inventoryLevels.deletedAt),
      ];

      if (!input.allowBackorder) {
        conditions.push(
          sql`(${inventoryLevels.stockedQuantity} - ${inventoryLevels.reservedQuantity}) >= ${input.quantity}`,
        );
      }

      const updated = await tx
        .update(inventoryLevels)
        .set({
          reservedQuantity: sql`${inventoryLevels.reservedQuantity} + ${input.quantity}`,
          updatedAt: new Date(),
        })
        .where(and(...conditions))
        .returning();

      if (updated.length === 0) {
        const current = await tx
          .select()
          .from(inventoryLevels)
          .where(
            and(
              eq(inventoryLevels.inventoryItemId, input.inventoryItemId),
              eq(inventoryLevels.locationId, input.locationId),
              isNull(inventoryLevels.deletedAt),
            ),
          )
          .limit(1);
        const available = current[0] ? current[0].stockedQuantity - current[0].reservedQuantity : 0;

        throw new InsufficientInventoryError({
          inventoryItemId: input.inventoryItemId,
          locationId: input.locationId,
          requested: input.quantity,
          available,
        });
      }

      const [resRow] = await tx
        .insert(reservationItems)
        .values({
          id: generateEntityId("resitem"),
          inventoryItemId: input.inventoryItemId,
          locationId: input.locationId,
          lineItemId: input.lineItemId ?? null,
          quantity: input.quantity,
          description: input.description ?? null,
          allowBackorder: input.allowBackorder ?? false,
          metadata: input.metadata ?? null,
        })
        .returning();

      return toReservationDTO(resRow!);
    });
  }

  async rebindReservationLineItem(reservationId: string, lineItemId: string): Promise<void> {
    await this.db
      .update(reservationItems)
      .set({ lineItemId, updatedAt: new Date() })
      .where(and(eq(reservationItems.id, reservationId), isNull(reservationItems.deletedAt)));
  }

  async deleteReservation(id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [target] = await tx
        .select({
          inventoryItemId: reservationItems.inventoryItemId,
          locationId: reservationItems.locationId,
        })
        .from(reservationItems)
        .where(and(eq(reservationItems.id, id), isNull(reservationItems.deletedAt)))
        .limit(1);

      if (!target) {
        return false;
      }

      // Lock the level before the reservation, matching shipments, so the two cannot deadlock.
      await this.lockLevel(tx, target);

      const [existing] = await tx
        .update(reservationItems)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(reservationItems.id, id), isNull(reservationItems.deletedAt)))
        .returning();

      if (!existing) {
        return false;
      }

      await tx
        .update(inventoryLevels)
        .set({
          reservedQuantity: sql`GREATEST(0, ${inventoryLevels.reservedQuantity} - ${existing.quantity})`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(inventoryLevels.inventoryItemId, existing.inventoryItemId),
            eq(inventoryLevels.locationId, existing.locationId),
          ),
        );

      return true;
    });
  }

  private async lockLevel(
    tx: InventoryExecutor,
    level: { inventoryItemId: string; locationId: string },
  ): Promise<{ stockedQuantity: number } | undefined> {
    const [locked] = await tx
      .select({ stockedQuantity: inventoryLevels.stockedQuantity })
      .from(inventoryLevels)
      .where(
        and(
          eq(inventoryLevels.inventoryItemId, level.inventoryItemId),
          eq(inventoryLevels.locationId, level.locationId),
        ),
      )
      .for("update");

    return locked;
  }

  /** Soft-deleted levels are included so retired locations keep accurate quantities. */
  private async commitStockInTransaction(
    tx: InventoryExecutor,
    input: StockMovementInput,
  ): Promise<ShipmentCommitmentRecord> {
    const lockedLevel = await this.lockLevel(tx, input);
    const candidates = await tx
      .select()
      .from(reservationItems)
      .where(
        and(
          eq(reservationItems.inventoryItemId, input.inventoryItemId),
          eq(reservationItems.locationId, input.locationId),
          isNull(reservationItems.deletedAt),
        ),
      )
      .orderBy(asc(reservationItems.createdAt), asc(reservationItems.id))
      .for("update");

    // The line's own reservations come first, then unassigned ones; both stay oldest first.
    const ordered = [
      ...candidates.filter((res) => res.lineItemId === input.lineItemId),
      ...candidates.filter((res) => res.lineItemId === null),
    ];

    let remaining = input.quantity;
    let consumed = 0;
    const now = new Date();

    for (const reservation of ordered) {
      if (remaining <= 0) {
        break;
      }

      const take = Math.min(reservation.quantity, remaining);

      if (take >= reservation.quantity) {
        await tx
          .update(reservationItems)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(reservationItems.id, reservation.id));
      } else {
        await tx
          .update(reservationItems)
          .set({ quantity: reservation.quantity - take, updatedAt: now })
          .where(eq(reservationItems.id, reservation.id));
      }

      remaining -= take;
      consumed += take;
    }

    await tx
      .update(inventoryLevels)
      .set({
        stockedQuantity: sql`GREATEST(0, ${inventoryLevels.stockedQuantity} - ${input.quantity})`,
        reservedQuantity: sql`GREATEST(0, ${inventoryLevels.reservedQuantity} - ${consumed})`,
        updatedAt: now,
      })
      .where(
        and(
          eq(inventoryLevels.inventoryItemId, input.inventoryItemId),
          eq(inventoryLevels.locationId, input.locationId),
        ),
      );

    return {
      inventoryItemId: input.inventoryItemId,
      locationId: input.locationId,
      lineItemId: input.lineItemId,
      quantity: input.quantity,
      consumedFromReservation: consumed,
      stockDecremented: Math.min(lockedLevel?.stockedQuantity ?? 0, input.quantity),
    };
  }

  async findShipmentCommitment(shipmentId: string): Promise<ShipmentCommitment | null> {
    const [row] = await this.db
      .select()
      .from(inventoryShipmentCommitments)
      .where(eq(inventoryShipmentCommitments.shipmentId, shipmentId))
      .limit(1);

    return row ? { status: row.status, records: row.records } : null;
  }

  /**
   * Commits stock for every shipment line in one transaction, at most once per `shipmentId`.
   * A concurrent duplicate blocks on the ledger primary key until the first call finishes.
   */
  async commitShipment(input: CommitShipmentInput): Promise<CommitShipmentResult> {
    return this.db.transaction(async (tx) => {
      const claimed = await tx
        .insert(inventoryShipmentCommitments)
        .values({ shipmentId: input.shipmentId })
        .onConflictDoUpdate({
          target: inventoryShipmentCommitments.shipmentId,
          set: { status: "committed", records: [], updatedAt: new Date() },
          setWhere: eq(inventoryShipmentCommitments.status, "restored"),
        })
        .returning({ shipmentId: inventoryShipmentCommitments.shipmentId });

      if (claimed.length === 0) {
        const [existing] = await tx
          .select({ records: inventoryShipmentCommitments.records })
          .from(inventoryShipmentCommitments)
          .where(eq(inventoryShipmentCommitments.shipmentId, input.shipmentId));

        return { committed: false, records: existing?.records ?? [] };
      }

      await this.lockShipmentLevels(tx, input);

      const records: ShipmentCommitmentRecord[] = [];
      for (const line of input.lines) {
        let remaining = line.quantity;
        const lineReservations = await tx
          .select()
          .from(reservationItems)
          .where(
            and(
              eq(reservationItems.lineItemId, line.lineItemId),
              isNull(reservationItems.deletedAt),
            ),
          )
          .orderBy(asc(reservationItems.createdAt), asc(reservationItems.id));
        const preferredFirst = [
          ...lineReservations.filter((reservation) => reservation.locationId === input.locationId),
          ...lineReservations.filter((reservation) => reservation.locationId !== input.locationId),
        ];

        for (const reservation of preferredFirst) {
          if (remaining <= 0) {
            break;
          }

          const take = Math.min(reservation.quantity, remaining);
          records.push(
            await this.commitStockInTransaction(tx, {
              inventoryItemId: reservation.inventoryItemId,
              locationId: reservation.locationId,
              lineItemId: line.lineItemId,
              quantity: take,
            }),
          );
          remaining -= take;
        }

        if (remaining > 0 && line.inventoryItemId && input.locationId) {
          records.push(
            await this.commitStockInTransaction(tx, {
              inventoryItemId: line.inventoryItemId,
              locationId: input.locationId,
              lineItemId: line.lineItemId,
              quantity: remaining,
            }),
          );
        }
      }

      await tx
        .update(inventoryShipmentCommitments)
        .set({ records })
        .where(eq(inventoryShipmentCommitments.shipmentId, input.shipmentId));

      return { committed: true, records };
    });
  }

  /** Locks every level the shipment can touch in `(item, location)` order to avoid deadlocks. */
  private async lockShipmentLevels(
    tx: InventoryExecutor,
    input: CommitShipmentInput,
  ): Promise<void> {
    const lineItemIds = input.lines.map((line) => line.lineItemId);
    const reserved =
      lineItemIds.length > 0
        ? await tx
            .select({
              inventoryItemId: reservationItems.inventoryItemId,
              locationId: reservationItems.locationId,
            })
            .from(reservationItems)
            .where(
              and(
                inArray(reservationItems.lineItemId, lineItemIds),
                isNull(reservationItems.deletedAt),
              ),
            )
        : [];
    const pairs = [...reserved];

    for (const line of input.lines) {
      if (line.inventoryItemId && input.locationId) {
        pairs.push({ inventoryItemId: line.inventoryItemId, locationId: input.locationId });
      }
    }

    for (const pair of sortByLevel(pairs)) {
      await this.lockLevel(tx, pair);
    }
  }

  /**
   * Reverses a committed shipment in one transaction, at most once per commitment.
   * `legacyRecords` covers shipments committed before the ledger table existed.
   */
  async restoreShipment(
    shipmentId: string,
    legacyRecords: ShipmentCommitmentRecord[] = [],
  ): Promise<boolean> {
    return withPersistenceErrors(() =>
      this.db.transaction(async (tx) => {
        if (legacyRecords.length > 0) {
          await tx
            .insert(inventoryShipmentCommitments)
            .values({ shipmentId, records: legacyRecords })
            .onConflictDoNothing();
        }

        const [restored] = await tx
          .update(inventoryShipmentCommitments)
          .set({ status: "restored", updatedAt: new Date() })
          .where(
            and(
              eq(inventoryShipmentCommitments.shipmentId, shipmentId),
              eq(inventoryShipmentCommitments.status, "committed"),
            ),
          )
          .returning({ records: inventoryShipmentCommitments.records });

        if (!restored) {
          return false;
        }

        for (const record of sortByLevel(restored.records)) {
          await this.restoreStockInTransaction(tx, record);
        }

        return true;
      }),
    );
  }

  /**
   * Atomically locks candidate `inventory_level` rows (`SELECT ... FOR UPDATE`) in deterministic
   * `(inventoryItemId, locationId)` order, computes priority/split allocations, and inserts
   * reservations in a single database transaction so concurrent checkouts never oversell.
   */
  async allocateAndReserve(inputs: AllocateReservationItemInput[]): Promise<ReservationItemDTO[]> {
    if (inputs.length === 0) {
      return [];
    }

    const pairKeys = Array.from(
      new Set(
        inputs.flatMap((inp) =>
          inp.candidateLocationIds.map((locId) => `${inp.inventoryItemId}::${locId}`),
        ),
      ),
    ).sort();

    return this.db.transaction(async (tx) => {
      const availableMap = new Map<string, number>();

      for (const pair of pairKeys) {
        const [itemId, locId] = pair.split("::");

        if (!itemId || !locId) {
          continue;
        }

        const rows = await tx
          .select()
          .from(inventoryLevels)
          .where(
            and(
              eq(inventoryLevels.inventoryItemId, itemId),
              eq(inventoryLevels.locationId, locId),
              isNull(inventoryLevels.deletedAt),
            ),
          )
          .for("update");

        if (rows[0]) {
          availableMap.set(pair, rows[0].stockedQuantity - rows[0].reservedQuantity);
        }
      }

      const splits = computeAllocationSplits(inputs, availableMap);
      const created: ReservationItemDTO[] = [];
      const now = new Date();

      for (const split of splits) {
        await tx
          .update(inventoryLevels)
          .set({
            reservedQuantity: sql`${inventoryLevels.reservedQuantity} + ${split.quantity}`,
            updatedAt: now,
          })
          .where(
            and(
              eq(inventoryLevels.inventoryItemId, split.inventoryItemId),
              eq(inventoryLevels.locationId, split.locationId),
              isNull(inventoryLevels.deletedAt),
            ),
          );

        const [resRow] = await tx
          .insert(reservationItems)
          .values({
            id: generateEntityId("resitem"),
            inventoryItemId: split.inventoryItemId,
            locationId: split.locationId,
            lineItemId: split.lineItemId ?? null,
            quantity: split.quantity,
            description: split.description ?? null,
            allowBackorder: split.allowBackorder,
            metadata: null,
          })
          .returning();

        created.push(toReservationDTO(resRow!));
      }

      return created;
    });
  }

  /**
   * Adds stock back to the level, recreating it when missing. A soft-deleted level keeps its
   * `deletedAt`, so quantities stay accurate without making a retired location sellable again.
   */
  private async restoreStockInTransaction(
    tx: InventoryExecutor,
    record: ShipmentCommitmentRecord,
  ): Promise<void> {
    const { inventoryItemId, locationId, lineItemId } = record;
    const stocked = record.stockDecremented ?? record.quantity;
    const reserved = record.consumedFromReservation;

    await tx
      .insert(inventoryLevels)
      .values({
        id: generateEntityId("ilev"),
        inventoryItemId,
        locationId,
        stockedQuantity: stocked,
        reservedQuantity: reserved,
      })
      .onConflictDoUpdate({
        target: [inventoryLevels.inventoryItemId, inventoryLevels.locationId],
        set: {
          stockedQuantity: sql`${inventoryLevels.stockedQuantity} + ${stocked}`,
          reservedQuantity: sql`${inventoryLevels.reservedQuantity} + ${reserved}`,
          updatedAt: new Date(),
        },
      });

    if (reserved > 0) {
      await tx.insert(reservationItems).values({
        id: generateEntityId("resitem"),
        inventoryItemId,
        locationId,
        lineItemId,
        quantity: reserved,
        description: "Restored shipment reservation",
        allowBackorder: true,
      });
    }
  }
}
