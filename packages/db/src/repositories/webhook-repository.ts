import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { loadEnv } from "@zay/config";
import type { CreateWebhookInput, UpdateWebhookInput, WebhookEndpointDTO } from "@zay/types";
import { desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { PersistenceError } from "../errors.js";
import { generateEntityId } from "../id.js";
import { webhookEndpoints } from "../schemas/platform.js";
import { generatePrefixedToken } from "../token-utils.js";

export interface WebhookRepository {
  list(): Promise<WebhookEndpointDTO[]>;
  listActiveForEvent(eventName: string): Promise<WebhookEndpointDTO[]>;
  create(input: CreateWebhookInput): Promise<WebhookEndpointDTO>;
  update(id: string, input: UpdateWebhookInput): Promise<WebhookEndpointDTO | null>;
  delete(id: string): Promise<boolean>;
}

const ENCRYPTED_SECRET_PREFIX = "enc:v1:";

function deriveWebhookEncryptionKey(masterSecret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", masterSecret, "zay:webhook-secret", "aes-256-gcm", 32));
}

function encryptWebhookSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${ENCRYPTED_SECRET_PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptWebhookSecret(stored: string, key: Buffer): string {
  if (!stored.startsWith(ENCRYPTED_SECRET_PREFIX)) {
    // Backward compatibility for legacy unencrypted webhook secrets
    return stored;
  }

  const parts = stored.slice(ENCRYPTED_SECRET_PREFIX.length).split(":");
  const [ivHex, tagHex, dataHex] = parts;

  if (parts.length !== 3 || !ivHex || !tagHex || !dataHex) {
    throw new PersistenceError("Malformed encrypted webhook secret.");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));

  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString(
    "utf8",
  );
}

function generateWebhookSecret(): { secret: string; redactedSecret: string } {
  const { token, redacted } = generatePrefixedToken("whsec_", 24);
  return { secret: token, redactedSecret: redacted };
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
  private readonly encryptionKey: Buffer;

  constructor(
    private readonly db: NodePgDatabase<Record<string, unknown>>,
    encryptionSecret?: string,
  ) {
    this.encryptionKey = deriveWebhookEncryptionKey(encryptionSecret ?? loadEnv().authSecret);
  }

  private toDTO(row: typeof webhookEndpoints.$inferSelect): WebhookEndpointDTO {
    return {
      id: row.id,
      url: row.url,
      events: row.events ?? [],
      secret: decryptWebhookSecret(row.secret, this.encryptionKey),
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
    const encryptedSecret = encryptWebhookSecret(secret, this.encryptionKey);

    const [row] = await this.db
      .insert(webhookEndpoints)
      .values({
        id: generateEntityId("wh"),
        url: input.url,
        events: input.events,
        secret: encryptedSecret,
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
