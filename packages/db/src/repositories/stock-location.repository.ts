import type {
  CreateStockLocationInput,
  StockLocationDTO,
  UpdateStockLocationInput,
} from "@zay/types";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateEntityId } from "../id.js";
import { stockLocations } from "../schemas/stock-location.js";

export interface StockLocationRepository {
  list(): Promise<StockLocationDTO[]>;
  findById(id: string): Promise<StockLocationDTO | null>;
  findByIds(ids: string[]): Promise<StockLocationDTO[]>;
  create(input: CreateStockLocationInput): Promise<StockLocationDTO>;
  update(id: string, input: UpdateStockLocationInput): Promise<StockLocationDTO | null>;
  softDelete(id: string): Promise<boolean>;
}

function toDTO(row: typeof stockLocations.$inferSelect): StockLocationDTO {
  return {
    id: row.id,
    name: row.name,
    address: row.address ?? null,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PostgresStockLocationRepository implements StockLocationRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async list(): Promise<StockLocationDTO[]> {
    const rows = await this.db
      .select()
      .from(stockLocations)
      .where(isNull(stockLocations.deletedAt));

    return rows.map(toDTO);
  }

  async findById(id: string): Promise<StockLocationDTO | null> {
    const rows = await this.db
      .select()
      .from(stockLocations)
      .where(and(eq(stockLocations.id, id), isNull(stockLocations.deletedAt)))
      .limit(1);

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async findByIds(ids: string[]): Promise<StockLocationDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(stockLocations)
      .where(and(inArray(stockLocations.id, ids), isNull(stockLocations.deletedAt)));

    return rows.map(toDTO);
  }

  async create(input: CreateStockLocationInput): Promise<StockLocationDTO> {
    const id = generateEntityId("sloc");
    const [inserted] = await this.db
      .insert(stockLocations)
      .values({
        id,
        name: input.name,
        address: input.address
          ? {
              address1: input.address.address1,
              address2: input.address.address2 ?? null,
              city: input.address.city,
              province: input.address.province ?? null,
              postalCode: input.address.postalCode ?? null,
              countryCode: input.address.countryCode.toLowerCase(),
            }
          : null,
        metadata: input.metadata ?? null,
      })
      .returning();

    return toDTO(inserted!);
  }

  async update(id: string, input: UpdateStockLocationInput): Promise<StockLocationDTO | null> {
    const values: Partial<typeof stockLocations.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.name !== undefined) {
      values.name = input.name;
    }

    if (input.address !== undefined) {
      values.address = input.address
        ? {
            address1: input.address.address1,
            address2: input.address.address2 ?? null,
            city: input.address.city,
            province: input.address.province ?? null,
            postalCode: input.address.postalCode ?? null,
            countryCode: input.address.countryCode.toLowerCase(),
          }
        : null;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await this.db
      .update(stockLocations)
      .set(values)
      .where(and(eq(stockLocations.id, id), isNull(stockLocations.deletedAt)))
      .returning();

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await this.db
      .update(stockLocations)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(stockLocations.id, id), isNull(stockLocations.deletedAt)))
      .returning({ id: stockLocations.id });

    return rows.length > 0;
  }
}
