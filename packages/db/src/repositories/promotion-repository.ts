import type {
  CreatePromotionInput,
  PromotionDTO,
  PromotionStatus,
  PromotionType,
  PromotionValueType,
  RemoteQueryFindAllOptions,
  UpdatePromotionInput,
} from "@zay/types";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { promotions } from "../schemas/promotion.js";

export interface PromotionRepository {
  list(options?: RemoteQueryFindAllOptions): Promise<PromotionDTO[]>;
  findById(id: string): Promise<PromotionDTO | null>;
  findByIds(ids: string[]): Promise<PromotionDTO[]>;
  findByCode(code: string): Promise<PromotionDTO | null>;
  findByCodes?(codes: string[]): Promise<PromotionDTO[]>;
  create(input: CreatePromotionInput): Promise<PromotionDTO>;
  update(id: string, input: UpdatePromotionInput): Promise<PromotionDTO | null>;
  incrementUsage(id: string): Promise<boolean>;
  decrementUsage(id: string): Promise<void>;
  softDelete(id: string): Promise<boolean>;
}

function toDTO(row: typeof promotions.$inferSelect): PromotionDTO {
  return {
    id: row.id,
    code: row.code,
    type: row.type as PromotionType,
    valueType: row.valueType as PromotionValueType,
    value: row.value,
    currencyCode: row.currencyCode ?? null,
    status: row.status as PromotionStatus,
    usageLimit: row.usageLimit ?? null,
    usageCount: row.usageCount,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    campaignId: row.campaignId ?? null,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PostgresPromotionRepository implements PromotionRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async list(options: RemoteQueryFindAllOptions = {}): Promise<PromotionDTO[]> {
    const query = this.db.select().from(promotions).where(isNull(promotions.deletedAt)).$dynamic();
    const rows = await (options.limit === undefined ? query : query.limit(options.limit));
    return rows.map(toDTO);
  }

  async findById(id: string): Promise<PromotionDTO | null> {
    const rows = await this.db
      .select()
      .from(promotions)
      .where(and(eq(promotions.id, id), isNull(promotions.deletedAt)))
      .limit(1);

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async findByIds(ids: string[]): Promise<PromotionDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(promotions)
      .where(and(inArray(promotions.id, ids), isNull(promotions.deletedAt)));

    return rows.map(toDTO);
  }

  async findByCode(code: string): Promise<PromotionDTO | null> {
    const rows = await this.db
      .select()
      .from(promotions)
      .where(and(eq(promotions.code, code.trim().toUpperCase()), isNull(promotions.deletedAt)))
      .limit(1);

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async findByCodes(codes: string[]): Promise<PromotionDTO[]> {
    const normalized = Array.from(
      new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean)),
    );

    if (normalized.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(promotions)
      .where(and(inArray(promotions.code, normalized), isNull(promotions.deletedAt)));

    return rows.map(toDTO);
  }

  async create(input: CreatePromotionInput): Promise<PromotionDTO> {
    const id = generateEntityId("promo");
    return withPersistenceErrors(async () => {
      const [inserted] = await this.db
        .insert(promotions)
        .values({
          id,
          code: input.code.trim().toUpperCase(),
          type: input.type ?? "standard",
          valueType: input.valueType,
          value: input.value,
          currencyCode: input.currencyCode?.toLowerCase() ?? null,
          status: input.status ?? "active",
          usageLimit: input.usageLimit ?? null,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
          campaignId: input.campaignId ?? null,
          metadata: input.metadata ?? null,
        })
        .returning();

      return toDTO(inserted!);
    });
  }

  async update(id: string, input: UpdatePromotionInput): Promise<PromotionDTO | null> {
    const values: Partial<typeof promotions.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.code !== undefined) {
      values.code = input.code.trim().toUpperCase();
    }

    if (input.type !== undefined) {
      values.type = input.type;
    }

    if (input.valueType !== undefined) {
      values.valueType = input.valueType;
    }

    if (input.value !== undefined) {
      values.value = input.value;
    }

    if (input.currencyCode !== undefined) {
      values.currencyCode = input.currencyCode?.toLowerCase() ?? null;
    }

    if (input.status !== undefined) {
      values.status = input.status;
    }

    if (input.usageLimit !== undefined) {
      values.usageLimit = input.usageLimit;
    }

    if (input.startsAt !== undefined) {
      values.startsAt = input.startsAt ? new Date(input.startsAt) : null;
    }

    if (input.endsAt !== undefined) {
      values.endsAt = input.endsAt ? new Date(input.endsAt) : null;
    }

    if (input.campaignId !== undefined) {
      values.campaignId = input.campaignId;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    return withPersistenceErrors(async () => {
      const rows = await this.db
        .update(promotions)
        .set(values)
        .where(and(eq(promotions.id, id), isNull(promotions.deletedAt)))
        .returning();

      return rows[0] ? toDTO(rows[0]) : null;
    });
  }

  async incrementUsage(id: string): Promise<boolean> {
    const rows = await this.db
      .update(promotions)
      .set({
        usageCount: sql`${promotions.usageCount} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(promotions.id, id),
          isNull(promotions.deletedAt),
          or(isNull(promotions.usageLimit), lt(promotions.usageCount, promotions.usageLimit)),
        ),
      )
      .returning({ id: promotions.id });

    return rows.length > 0;
  }

  async decrementUsage(id: string): Promise<void> {
    await this.db
      .update(promotions)
      .set({
        usageCount: sql`GREATEST(0, ${promotions.usageCount} - 1)`,
        updatedAt: new Date(),
      })
      .where(and(eq(promotions.id, id), isNull(promotions.deletedAt)));
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await this.db
      .update(promotions)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(promotions.id, id), isNull(promotions.deletedAt)))
      .returning({ id: promotions.id });

    return rows.length > 0;
  }
}
