import { randomBytes } from "node:crypto";
import type { CreateWebhookInput, UpdateWebhookInput, WebhookEndpointDTO } from "@zay/types";
import { desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateEntityId } from "../id.js";
import { webhookEndpoints } from "../schemas/platform.js";

export interface WebhookRepository {
  list(): Promise<WebhookEndpointDTO[]>;
  listActiveForEvent(eventName: string): Promise<WebhookEndpointDTO[]>;
  create(input: CreateWebhookInput): Promise<WebhookEndpointDTO>;
  update(id: string, input: UpdateWebhookInput): Promise<WebhookEndpointDTO | null>;
  delete(id: string): Promise<boolean>;
}

function generateWebhookSecret(): { secret: string; redactedSecret: string } {
  const raw = randomBytes(24).toString("hex");
  const secret = `whsec_${raw}`;
  const redactedSecret = `whsec_${raw.slice(0, 4)}***${raw.slice(-4)}`;

  return { secret, redactedSecret };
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
