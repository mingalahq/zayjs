import { randomBytes } from "node:crypto";
import type {
  ApiKeyDTO,
  ApiKeyType,
  CreateApiKeyInput,
  StoreSettingsDTO,
  UpdateStoreInput,
} from "@zay/types";
import { desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { apiKeys, stores } from "../schemas/platform.js";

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

  private toKeyDTO(row: typeof apiKeys.$inferSelect): ApiKeyDTO {
    return {
      id: row.id,
      title: row.title,
      type: row.type as ApiKeyType,
      token: row.token,
      redacted: row.redacted,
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
    const rows = await this.db.select().from(apiKeys).where(eq(apiKeys.token, token)).limit(1);

    if (!rows[0] || rows[0].revokedAt) {
      return null;
    }

    return this.toKeyDTO(rows[0]);
  }

  async createApiKey(input: CreateApiKeyInput, createdBy?: string | null): Promise<ApiKeyDTO> {
    const type = input.type ?? "publishable";
    const { token, redacted } = generateApiToken(type);
    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(apiKeys)
        .values({
          id: generateEntityId("apk"),
          title: input.title,
          type,
          token,
          redacted,
          createdBy: createdBy ?? null,
        })
        .returning(),
    );

    return this.toKeyDTO(row!);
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
