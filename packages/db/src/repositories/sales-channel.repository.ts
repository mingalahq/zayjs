import type { CreateSalesChannelInput, SalesChannelDTO, UpdateSalesChannelInput } from "@zay/types";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateEntityId } from "../id.js";
import { salesChannels } from "../schemas/sales-channel.js";

export interface SalesChannelRepository {
  list(): Promise<SalesChannelDTO[]>;
  findById(id: string): Promise<SalesChannelDTO | null>;
  findByIds(ids: string[]): Promise<SalesChannelDTO[]>;
  findDefault(): Promise<SalesChannelDTO | null>;
  create(input: CreateSalesChannelInput): Promise<SalesChannelDTO>;
  update(id: string, input: UpdateSalesChannelInput): Promise<SalesChannelDTO | null>;
  softDelete(id: string): Promise<boolean>;
}

function toDTO(row: typeof salesChannels.$inferSelect): SalesChannelDTO {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    isDisabled: row.isDisabled,
    isDefault: row.isDefault,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PostgresSalesChannelRepository implements SalesChannelRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async list(): Promise<SalesChannelDTO[]> {
    const rows = await this.db.select().from(salesChannels).where(isNull(salesChannels.deletedAt));
    return rows.map(toDTO);
  }

  async findById(id: string): Promise<SalesChannelDTO | null> {
    const rows = await this.db
      .select()
      .from(salesChannels)
      .where(and(eq(salesChannels.id, id), isNull(salesChannels.deletedAt)))
      .limit(1);

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async findByIds(ids: string[]): Promise<SalesChannelDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(salesChannels)
      .where(and(inArray(salesChannels.id, ids), isNull(salesChannels.deletedAt)));

    return rows.map(toDTO);
  }

  async findDefault(): Promise<SalesChannelDTO | null> {
    const rows = await this.db
      .select()
      .from(salesChannels)
      .where(and(eq(salesChannels.isDefault, true), isNull(salesChannels.deletedAt)))
      .limit(1);

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async create(input: CreateSalesChannelInput): Promise<SalesChannelDTO> {
    const id = generateEntityId("sc");
    const [inserted] = await this.db
      .insert(salesChannels)
      .values({
        id,
        name: input.name,
        description: input.description ?? null,
        isDisabled: input.isDisabled ?? false,
        isDefault: input.isDefault ?? false,
        metadata: input.metadata ?? null,
      })
      .returning();

    return toDTO(inserted!);
  }

  async update(id: string, input: UpdateSalesChannelInput): Promise<SalesChannelDTO | null> {
    const values: Partial<typeof salesChannels.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.name !== undefined) {
      values.name = input.name;
    }

    if (input.description !== undefined) {
      values.description = input.description;
    }

    if (input.isDisabled !== undefined) {
      values.isDisabled = input.isDisabled;
    }

    if (input.isDefault !== undefined) {
      values.isDefault = input.isDefault;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await this.db
      .update(salesChannels)
      .set(values)
      .where(and(eq(salesChannels.id, id), isNull(salesChannels.deletedAt)))
      .returning();

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await this.db
      .update(salesChannels)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(salesChannels.id, id), isNull(salesChannels.deletedAt)))
      .returning({ id: salesChannels.id });

    return rows.length > 0;
  }
}
