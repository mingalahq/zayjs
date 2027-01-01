import type { OutboxEventDTO, OutboxStatus } from "@zay/types";
import { and, asc, desc, eq, ilike, or, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { escapeLikePattern } from "../query-utils.js";
import { eventOutbox } from "../schemas/platform.js";

export interface OutboxListParams {
  limit?: number;
  offset?: number;
  status?: OutboxStatus;
  q?: string;
  sort?: string;
  direction?: "asc" | "desc";
}

export interface OutboxRepository {
  enqueue(
    eventName: string,
    payload: unknown,
    tx?: unknown,
    nextRetryAt?: Date,
  ): Promise<OutboxEventDTO>;
  claimDue(limit?: number, leaseMs?: number): Promise<OutboxEventDTO[]>;
  claimById?(id: string, leaseMs?: number): Promise<boolean>;
  markDelivered(id: string): Promise<void>;
  markRetryOrFailed(
    id: string,
    attempts: number,
    errorMessage: string,
    maxAttempts?: number,
  ): Promise<void>;
  list(limit?: number): Promise<OutboxEventDTO[]>;
  listAll(status?: OutboxStatus): Promise<OutboxEventDTO[]>;
  listPaginated(params?: OutboxListParams): Promise<{ events: OutboxEventDTO[]; count: number }>;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export class PostgresOutboxRepository implements OutboxRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toDTO(row: typeof eventOutbox.$inferSelect): OutboxEventDTO {
    return {
      id: row.id,
      eventName: row.eventName,
      payload: row.payload,
      status: row.status as OutboxStatus,
      attempts: row.attempts,
      lastError: row.lastError ?? null,
      nextRetryAt: row.nextRetryAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    };
  }

  async enqueue(
    eventName: string,
    payload: unknown,
    tx?: unknown,
    nextRetryAt?: Date,
  ): Promise<OutboxEventDTO> {
    return withPersistenceErrors(async () => {
      const executor = (tx as NodePgDatabase<Record<string, unknown>> | undefined) ?? this.db;

      const [row] = await executor
        .insert(eventOutbox)
        .values({
          id: generateEntityId("evt"),
          eventName,
          payload,
          status: "pending",
          ...(nextRetryAt ? { nextRetryAt } : {}),
        })
        .returning();

      return this.toDTO(row!);
    });
  }

  async claimDue(limit = 25, leaseMs = 30_000): Promise<OutboxEventDTO[]> {
    const safeLimit = Math.max(1, Math.floor(limit));
    const leaseUntil = new Date(Date.now() + Math.max(1000, leaseMs));

    const result = await this.db.execute(sql`
      UPDATE event_outbox
      SET next_retry_at = ${leaseUntil}
      WHERE id IN (
        SELECT id
        FROM event_outbox
        WHERE status = 'pending'
          AND next_retry_at <= NOW()
        ORDER BY created_at ASC
        LIMIT ${safeLimit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING
        id,
        event_name AS "eventName",
        payload,
        status,
        attempts,
        last_error AS "lastError",
        next_retry_at AS "nextRetryAt",
        created_at AS "createdAt",
        delivered_at AS "deliveredAt"
    `);

    const rows = (result.rows ?? []) as Array<{
      id: string;
      eventName: string;
      payload: unknown;
      status: string;
      attempts: number;
      lastError: string | null;
      nextRetryAt: Date | string;
      createdAt: Date | string;
      deliveredAt: Date | string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      eventName: row.eventName,
      payload: row.payload,
      status: row.status as OutboxStatus,
      attempts: Number(row.attempts ?? 0),
      lastError: row.lastError ?? null,
      nextRetryAt: toIsoString(row.nextRetryAt),
      createdAt: toIsoString(row.createdAt),
      deliveredAt: row.deliveredAt ? toIsoString(row.deliveredAt) : null,
    }));
  }

  async claimById(id: string, leaseMs = 30_000): Promise<boolean> {
    const leaseUntil = new Date(Date.now() + Math.max(1000, leaseMs));

    const result = await this.db.execute(sql`
      UPDATE event_outbox
      SET next_retry_at = ${leaseUntil}
      WHERE id = ${id}
        AND status = 'pending'
        AND next_retry_at <= NOW()
      RETURNING id
    `);

    return (result.rows?.length ?? 0) > 0;
  }

  async markDelivered(id: string): Promise<void> {
    await this.db
      .update(eventOutbox)
      .set({ status: "delivered", deliveredAt: new Date() })
      .where(and(eq(eventOutbox.id, id), eq(eventOutbox.status, "pending")));
  }

  async markRetryOrFailed(
    id: string,
    attempts: number,
    errorMessage: string,
    maxAttempts = 5,
  ): Promise<void> {
    const failed = attempts >= maxAttempts;
    const backoffMs = Math.min(60_000, 1000 * 2 ** attempts);

    await this.db
      .update(eventOutbox)
      .set({
        attempts,
        lastError: errorMessage,
        status: failed ? "failed" : "pending",
        nextRetryAt: new Date(Date.now() + backoffMs),
      })
      .where(and(eq(eventOutbox.id, id), eq(eventOutbox.status, "pending")));
  }

  async list(limit = 50): Promise<OutboxEventDTO[]> {
    const rows = await this.db
      .select()
      .from(eventOutbox)
      .orderBy(desc(eventOutbox.createdAt))
      .limit(limit);

    return rows.map((row) => this.toDTO(row));
  }

  async listAll(status?: OutboxStatus): Promise<OutboxEventDTO[]> {
    const rows = status
      ? await this.db
          .select()
          .from(eventOutbox)
          .where(eq(eventOutbox.status, status))
          .orderBy(desc(eventOutbox.createdAt))
      : await this.db.select().from(eventOutbox).orderBy(desc(eventOutbox.createdAt));

    return rows.map((row) => this.toDTO(row));
  }

  async listPaginated(
    params: OutboxListParams = {},
  ): Promise<{ events: OutboxEventDTO[]; count: number }> {
    const limit = params.limit ?? 20;
    const offset = params.offset ?? 0;
    const conditions: SQL[] = [];

    if (params.status) {
      conditions.push(eq(eventOutbox.status, params.status));
    }

    const trimmedQuery = params.q?.trim();

    if (trimmedQuery) {
      const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
      const searchCond = or(
        ilike(eventOutbox.id, pattern),
        ilike(eventOutbox.eventName, pattern),
        ilike(eventOutbox.status, pattern),
        ilike(eventOutbox.lastError, pattern),
      );

      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const direction = params.direction === "asc" ? asc : desc;
    const orderBy = (() => {
      if (params.sort === "eventName") {
        return [direction(eventOutbox.eventName), asc(eventOutbox.id)];
      }
      if (params.sort === "status") {
        return [direction(eventOutbox.status), asc(eventOutbox.id)];
      }
      if (params.sort === "attempts") {
        return [direction(eventOutbox.attempts), asc(eventOutbox.id)];
      }
      if (params.sort === "deliveredAt") {
        return [direction(eventOutbox.deliveredAt), asc(eventOutbox.id)];
      }
      if (params.sort === "createdAt") {
        return [direction(eventOutbox.createdAt), asc(eventOutbox.id)];
      }
      return [desc(eventOutbox.createdAt), asc(eventOutbox.id)];
    })();

    const [rows, countRows] = await Promise.all([
      whereClause
        ? this.db
            .select()
            .from(eventOutbox)
            .where(whereClause)
            .orderBy(...orderBy)
            .limit(limit)
            .offset(offset)
        : this.db
            .select()
            .from(eventOutbox)
            .orderBy(...orderBy)
            .limit(limit)
            .offset(offset),
      whereClause
        ? this.db.select({ count: sql<number>`count(*)::int` }).from(eventOutbox).where(whereClause)
        : this.db.select({ count: sql<number>`count(*)::int` }).from(eventOutbox),
    ]);

    return {
      events: rows.map((r) => this.toDTO(r)),
      count: Number(countRows[0]?.count ?? 0),
    };
  }
}
