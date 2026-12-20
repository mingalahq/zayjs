import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type {
  ApiKeyDTO,
  ApiKeyType,
  CreateApiKeyInput,
  StoreSettingsDTO,
  UpdateStoreInput,
} from "@zay/types";
import { desc, eq, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { apiKeys, stores } from "../schemas/platform.js";

function hashSecretToken(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);

  if (bufA.length !== bufB.length) {
    return false;
  }

  return timingSafeEqual(bufA, bufB);
}

function generateApiToken(type: ApiKeyType): { token: string; redacted: string } {
  const prefix = type === "publishable" ? "pk_zay_" : "sk_zay_";
  const raw = randomBytes(20).toString("hex");
  const token = `${prefix}${raw}`;
  const redacted = `${prefix}${raw.slice(0, 4)}***${raw.slice(-4)}`;

  return { token, redacted };
}

export interface PlatformRepository {
  getStore(): Promise<StoreSettingsDTO>;
  updateStore(input: UpdateStoreInput): Promise<StoreSettingsDTO>;
  listApiKeys(): Promise<ApiKeyDTO[]>;
  findApiKeyByToken(token: string): Promise<ApiKeyDTO | null>;
  createApiKey(input: CreateApiKeyInput, createdBy?: string | null): Promise<ApiKeyDTO>;
  revokeApiKey(id: string): Promise<ApiKeyDTO | null>;
}

export class PostgresPlatformRepository implements PlatformRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toStoreDTO(row: typeof stores.$inferSelect): StoreSettingsDTO {
    return {
      id: row.id,
      name: row.name,
      defaultCurrencyCode: row.defaultCurrencyCode,
      supportedCurrencyCodes: row.supportedCurrencyCodes ?? ["usd"],
      defaultRegionId: row.defaultRegionId ?? null,
      defaultSalesChannelId: row.defaultSalesChannelId ?? null,
      defaultLocationId: row.defaultLocationId ?? null,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toKeyDTO(row: typeof apiKeys.$inferSelect, oneTimeSecretToken?: string): ApiKeyDTO {
    const type = row.type as ApiKeyType;
    const exposedToken = type === "secret" ? (oneTimeSecretToken ?? "") : row.token;

    return {
      id: row.id,
      title: row.title,
      type,
      token: exposedToken,
      redacted: row.redacted,
      scopes: row.scopes ?? null,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdBy: row.createdBy ?? null,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getStore(): Promise<StoreSettingsDTO> {
    const rows = await this.db.select().from(stores).limit(1);

    if (rows[0]) {
      return this.toStoreDTO(rows[0]);
    }

    const [created] = await this.db
      .insert(stores)
      .values({
        id: generateEntityId("store"),
        name: "Zay Commerce",
        defaultCurrencyCode: "usd",
        supportedCurrencyCodes: ["usd", "mmk", "thb"],
      })
      .returning();

    return this.toStoreDTO(created!);
  }

  async updateStore(input: UpdateStoreInput): Promise<StoreSettingsDTO> {
    const current = await this.getStore();
    const values: Partial<typeof stores.$inferInsert> = { updatedAt: new Date() };

    if (input.name !== undefined) {
      values.name = input.name;
    }

    if (input.defaultCurrencyCode !== undefined) {
      values.defaultCurrencyCode = input.defaultCurrencyCode.toLowerCase();
    }

    if (input.supportedCurrencyCodes !== undefined) {
      values.supportedCurrencyCodes = input.supportedCurrencyCodes.map((c) => c.toLowerCase());
    }

    if (input.defaultRegionId !== undefined) {
      values.defaultRegionId = input.defaultRegionId;
    }

    if (input.defaultSalesChannelId !== undefined) {
      values.defaultSalesChannelId = input.defaultSalesChannelId;
    }

    if (input.defaultLocationId !== undefined) {
      values.defaultLocationId = input.defaultLocationId;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const [updated] = await this.db
      .update(stores)
      .set(values)
      .where(eq(stores.id, current.id))
      .returning();

    return this.toStoreDTO(updated!);
  }

  async listApiKeys(): Promise<ApiKeyDTO[]> {
    const rows = await this.db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
    return rows.map((r) => this.toKeyDTO(r));
  }

  async findApiKeyByToken(token: string): Promise<ApiKeyDTO | null> {
    const hashed = hashSecretToken(token);
    const rows = await this.db
      .select()
      .from(apiKeys)
      .where(or(eq(apiKeys.token, hashed), eq(apiKeys.token, token)))
      .limit(1);

    const row = rows[0];

    if (!row || row.revokedAt) {
      return null;
    }

    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    const expected = row.token.startsWith("sha256:") ? hashed : token;

    if (!safeTokenEquals(row.token, expected)) {
      return null;
    }

    return this.toKeyDTO(row);
  }

  async createApiKey(input: CreateApiKeyInput, createdBy?: string | null): Promise<ApiKeyDTO> {
    const type = input.type ?? "publishable";
    const { token, redacted } = generateApiToken(type);
    const storedToken = type === "secret" ? hashSecretToken(token) : token;
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    const scopes =
      type === "secret" && input.scopes && input.scopes.length > 0
        ? Array.from(new Set(input.scopes))
        : null;

    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(apiKeys)
        .values({
          id: generateEntityId("apk"),
          title: input.title,
          type,
          token: storedToken,
          redacted,
          scopes,
          expiresAt,
          createdBy: createdBy ?? null,
        })
        .returning(),
    );

    return this.toKeyDTO(row!, type === "secret" ? token : undefined);
  }

  async revokeApiKey(id: string): Promise<ApiKeyDTO | null> {
    const now = new Date();
    const rows = await this.db
      .update(apiKeys)
      .set({ revokedAt: now, updatedAt: now })
      .where(eq(apiKeys.id, id))
      .returning();

    return rows[0] ? this.toKeyDTO(rows[0]) : null;
  }
}
