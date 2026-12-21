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
import { inventoryItems, inventoryLevels, reservationItems } from "../schemas/inventory.js";

export interface CommitShipmentStockInput {
  inventoryItemId: string;
  locationId: string;
  lineItemId?: string | null;
  quantity: number;
}

export interface RestoreShipmentStockInput {
  inventoryItemId: string;
  locationId: string;
  lineItemId?: string | null;
  quantity: number;
  restoreReservationQuantity: number;
  description?: string;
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
  listReservations(filters?: {
    inventoryItemId?: string;
    lineItemId?: string;
  }): Promise<ReservationItemDTO[]>;
  createReservation(input: CreateReservationInput): Promise<ReservationItemDTO>;
  allocateAndReserve(inputs: AllocateReservationItemInput[]): Promise<ReservationItemDTO[]>;
  rebindReservationLineItem(reservationId: string, lineItemId: string): Promise<void>;
  deleteReservation(id: string): Promise<boolean>;
  commitShipmentStock(
    input: CommitShipmentStockInput,
  ): Promise<{ level: InventoryLevelDTO | null; consumedFromReservations: number }>;
  restoreShipmentStock(input: RestoreShipmentStockInput): Promise<InventoryLevelDTO | null>;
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

function computeAllocationSplits(
  inputs: AllocateReservationItemInput[],
  availableMap: Map<string, number>,
): Array<{
  inventoryItemId: string;
  locationId: string;
  quantity: number;
  lineItemId?: string | null;
  allowBackorder: boolean;
  description?: string;
}> {
  const getKey = (itemId: string, locId: string) => `${itemId}::${locId}`;
  const planned: Array<{
    inventoryItemId: string;
    locationId: string;
    quantity: number;
    lineItemId?: string | null;
    allowBackorder: boolean;
    description?: string;
  }> = [];

  for (const req of inputs) {
    if (req.quantity <= 0 || req.candidateLocationIds.length === 0) {
      continue;
    }

    const fullFitLocation = req.candidateLocationIds.find(
      (locId) => (availableMap.get(getKey(req.inventoryItemId, locId)) ?? 0) >= req.quantity,
    );

    if (fullFitLocation) {
      const k = getKey(req.inventoryItemId, fullFitLocation);
      availableMap.set(k, (availableMap.get(k) ?? 0) - req.quantity);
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
      (sum, locId) => sum + Math.max(0, availableMap.get(getKey(req.inventoryItemId, locId)) ?? 0),
      0,
    );

    if (totalAvail >= req.quantity) {
      let remaining = req.quantity;

      for (const locId of req.candidateLocationIds) {
        if (remaining <= 0) {
          break;
        }

        const k = getKey(req.inventoryItemId, locId);
        const avail = Math.max(0, availableMap.get(k) ?? 0);

        if (avail === 0) {
          continue;
        }

        const take = Math.min(avail, remaining);
        availableMap.set(k, avail - take);
        planned.push({
          inventoryItemId: req.inventoryItemId,
          locationId: locId,
          quantity: take,
          lineItemId: req.lineItemId,
          allowBackorder: Boolean(req.allowBackorder),
          description: req.description,
        });
        remaining -= take;
      }

      continue;
    }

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
    const existing = await this.db
      .select()
      .from(inventoryLevels)
      .where(
        and(
          eq(inventoryLevels.inventoryItemId, inventoryItemId),
          eq(inventoryLevels.locationId, input.locationId),
        ),
      )
      .limit(1);

    if (existing[0]) {
      const [updated] = await this.db
        .update(inventoryLevels)
        .set({
          stockedQuantity: input.stockedQuantity ?? existing[0].stockedQuantity,
          incomingQuantity: input.incomingQuantity ?? existing[0].incomingQuantity,
          deletedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(inventoryLevels.id, existing[0].id))
        .returning();

      return toLevelDTO(updated!);
    }

    const [inserted] = await withPersistenceErrors(() =>
      this.db
        .insert(inventoryLevels)
        .values({
          id: generateEntityId("ilev"),
          inventoryItemId,
          locationId: input.locationId,
          stockedQuantity: input.stockedQuantity ?? 0,
          reservedQuantity: 0,
          incomingQuantity: input.incomingQuantity ?? 0,
        })
        .returning(),
    );

    return toLevelDTO(inserted!);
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

  async commitShipmentStock(
    input: CommitShipmentStockInput,
  ): Promise<{ level: InventoryLevelDTO | null; consumedFromReservations: number }> {
    const qty = Math.max(0, input.quantity);

    if (qty === 0) {
      return { level: null, consumedFromReservations: 0 };
    }

    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: inventoryLevels.id })
        .from(inventoryLevels)
        .where(
          and(
            eq(inventoryLevels.inventoryItemId, input.inventoryItemId),
            eq(inventoryLevels.locationId, input.locationId),
            isNull(inventoryLevels.deletedAt),
          ),
        )
        .for("update")
        .limit(1);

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

      const eligible = input.lineItemId
        ? candidates.filter((res) => res.lineItemId === input.lineItemId || res.lineItemId === null)
        : candidates;

      const ordered = [...eligible].sort((a, b) => {
        if (input.lineItemId) {
          const aMatch = a.lineItemId === input.lineItemId ? 0 : 1;
          const bMatch = b.lineItemId === input.lineItemId ? 0 : 1;

          if (aMatch !== bMatch) {
            return aMatch - bMatch;
          }
        }

        return a.createdAt.getTime() - b.createdAt.getTime();
      });

      let remaining = qty;
      let consumed = 0;
      const now = new Date();

      for (const res of ordered) {
        if (remaining <= 0) {
          break;
        }

        const take = Math.min(res.quantity, remaining);

        if (take >= res.quantity) {
          await tx
            .update(reservationItems)
            .set({ deletedAt: now, updatedAt: now })
            .where(eq(reservationItems.id, res.id));
        } else {
          await tx
            .update(reservationItems)
            .set({ quantity: res.quantity - take, updatedAt: now })
            .where(eq(reservationItems.id, res.id));
        }

        remaining -= take;
        consumed += take;
      }

      const [updatedLevel] = await tx
        .update(inventoryLevels)
        .set({
          stockedQuantity: sql`GREATEST(0, ${inventoryLevels.stockedQuantity} - ${qty})`,
          reservedQuantity: sql`GREATEST(0, ${inventoryLevels.reservedQuantity} - ${consumed})`,
          updatedAt: now,
        })
        .where(
          and(
            eq(inventoryLevels.inventoryItemId, input.inventoryItemId),
            eq(inventoryLevels.locationId, input.locationId),
            isNull(inventoryLevels.deletedAt),
          ),
        )
        .returning();

      return {
        level: updatedLevel ? toLevelDTO(updatedLevel) : null,
        consumedFromReservations: consumed,
      };
    });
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

  async restoreShipmentStock(input: RestoreShipmentStockInput): Promise<InventoryLevelDTO | null> {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [updatedLevel] = await tx
        .update(inventoryLevels)
        .set({
          stockedQuantity: sql`${inventoryLevels.stockedQuantity} + ${Math.max(0, input.quantity)}`,
          reservedQuantity: sql`${inventoryLevels.reservedQuantity} + ${Math.max(0, input.restoreReservationQuantity)}`,
          updatedAt: now,
        })
        .where(
          and(
            eq(inventoryLevels.inventoryItemId, input.inventoryItemId),
            eq(inventoryLevels.locationId, input.locationId),
            isNull(inventoryLevels.deletedAt),
          ),
        )
        .returning();

      if (input.restoreReservationQuantity > 0) {
        await tx.insert(reservationItems).values({
          id: generateEntityId("resitem"),
          inventoryItemId: input.inventoryItemId,
          locationId: input.locationId,
          lineItemId: input.lineItemId ?? null,
          quantity: input.restoreReservationQuantity,
          description: input.description ?? "Restored shipment reservation",
          allowBackorder: true,
        });
      }

      return updatedLevel ? toLevelDTO(updatedLevel) : null;
    });
  }
}
