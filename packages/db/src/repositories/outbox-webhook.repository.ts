import { randomBytes } from "node:crypto";
import type {
  CreateWebhookInput,
  OutboxEventDTO,
  OutboxStatus,
  UpdateWebhookInput,
  WebhookEndpointDTO,
} from "@zay/types";
import { and, desc, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { eventOutbox, webhookEndpoints } from "../schemas/platform.js";

export interface OutboxListParams {
  limit?: number;
  offset?: number;
  status?: OutboxStatus;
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
  listPaginated(params?: OutboxListParams): Promise<{ events: OutboxEventDTO[]; count: number }>;
}

export interface WebhookRepository {
  list(): Promise<WebhookEndpointDTO[]>;
  listActiveForEvent(eventName: string): Promise<WebhookEndpointDTO[]>;
  create(input: CreateWebhookInput): Promise<WebhookEndpointDTO>;
  update(id: string, input: UpdateWebhookInput): Promise<WebhookEndpointDTO | null>;
  delete(id: string): Promise<boolean>;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function generateWebhookSecret(): { secret: string; redactedSecret: string } {
  const raw = randomBytes(24).toString("hex");
  const secret = `whsec_${raw}`;
  const redactedSecret = `whsec_${raw.slice(0, 4)}***${raw.slice(-4)}`;

  return { secret, redactedSecret };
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
    const res = await this.db.execute(sql`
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

    const rows = (res.rows ?? []) as Array<{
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
    const res = await this.db.execute(sql`
      UPDATE event_outbox
      SET next_retry_at = ${leaseUntil}
      WHERE id = ${id}
        AND status = 'pending'
        AND next_retry_at <= NOW()
      RETURNING id
    `);

    return (res.rows?.length ?? 0) > 0;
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
    const { events } = await this.listPaginated({ limit, offset: 0 });
    return events;
  }

  async listPaginated(
    params: OutboxListParams = {},
  ): Promise<{ events: OutboxEventDTO[]; count: number }> {
    const limit = params.limit ?? 20;
    const offset = params.offset ?? 0;
    const whereClause = params.status ? eq(eventOutbox.status, params.status) : undefined;

    const [rows, countRows] = await Promise.all([
      whereClause
        ? this.db
            .select()
            .from(eventOutbox)
            .where(whereClause)
            .orderBy(desc(eventOutbox.createdAt))
            .limit(limit)
            .offset(offset)
        : this.db
            .select()
            .from(eventOutbox)
            .orderBy(desc(eventOutbox.createdAt))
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

function matchesEventPattern(patterns: string[], eventName: string): boolean {
  return patterns.some((pattern) => {
    if (pattern === "*" || pattern === eventName) {
      return true;
    }

    if (pattern.endsWith(".*")) {
      return eventName.startsWith(pattern.slice(0, -1));
    }

    return false;
  });
}

export class PostgresWebhookRepository implements WebhookRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toDTO(row: typeof webhookEndpoints.$inferSelect): WebhookEndpointDTO {
    return {
      id: row.id,
      url: row.url,
      events: row.events ?? [],
      secret: row.secret,
      redactedSecret: row.redactedSecret,
      isActive: row.isActive,
      description: row.description ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(): Promise<WebhookEndpointDTO[]> {
    const rows = await this.db
      .select()
      .from(webhookEndpoints)
      .orderBy(desc(webhookEndpoints.createdAt));

    return rows.map((r) => this.toDTO(r));
  }

  async listActiveForEvent(eventName: string): Promise<WebhookEndpointDTO[]> {
    const rows = await this.db
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.isActive, true));

    return rows.map((r) => this.toDTO(r)).filter((wh) => matchesEventPattern(wh.events, eventName));
  }

  async create(input: CreateWebhookInput): Promise<WebhookEndpointDTO> {
    const { secret, redactedSecret } = generateWebhookSecret();
    const [row] = await this.db
      .insert(webhookEndpoints)
      .values({
        id: generateEntityId("wh"),
        url: input.url,
        events: input.events,
        secret,
        redactedSecret,
        isActive: input.isActive ?? true,
        description: input.description ?? null,
      })
      .returning();

    return this.toDTO(row!);
  }

  async update(id: string, input: UpdateWebhookInput): Promise<WebhookEndpointDTO | null> {
    const values: Partial<typeof webhookEndpoints.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.url !== undefined) {
      values.url = input.url;
    }

    if (input.events !== undefined) {
      values.events = input.events;
    }

    if (input.isActive !== undefined) {
      values.isActive = input.isActive;
    }

    if (input.description !== undefined) {
      values.description = input.description ?? null;
    }

    const rows = await this.db
      .update(webhookEndpoints)
      .set(values)
      .where(eq(webhookEndpoints.id, id))
      .returning();

    return rows[0] ? this.toDTO(rows[0]) : null;
  }

  async delete(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(webhookEndpoints)
      .where(eq(webhookEndpoints.id, id))
      .returning({ id: webhookEndpoints.id });

    return rows.length > 0;
  }
}
