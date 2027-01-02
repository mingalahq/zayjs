import type { ZayDbClient } from "../client.js";
import type { PostgresLinkStore } from "../links/postgres-link-store.js";
import type { allCoreTables } from "../schemas/index.js";

export type SeedDb = ZayDbClient<typeof allCoreTables>["db"];

export interface SeedContext {
  db: SeedDb;
  linkStore: PostgresLinkStore;
}

export interface SeededProductSummary {
  productId: string;
  variantId: string;
  priceSetId: string;
  title: string;
  variantTitle: string;
  sku: string;
  pricesByCurrency: Record<string, number>;
}

export interface SeededCustomerSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  city: string;
  countryCode: string;
}

export interface SeededRegionSummary {
  id: string;
  currencyCode: string;
  iso2: string;
}

export interface OrderSeedDeps {
  defaultChannelId: string;
  regions: SeededRegionSummary[];
  customers: SeededCustomerSummary[];
  products: SeededProductSummary[];
}

export function buildCurrencyPrices(usdCents: number): Record<string, number> {
  return {
    usd: usdCents,
    mmk: Math.round((usdCents / 100) * 3500),
    thb: Math.round(usdCents * 35),
    sgd: Math.round(usdCents * 1.35),
    jpy: Math.round((usdCents / 100) * 150),
  };
}

export async function insertInChunks<T>(
  rows: T[],
  insertChunk: (chunk: T[]) => Promise<unknown>,
  chunkSize = 100,
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    await insertChunk(rows.slice(offset, offset + chunkSize));
  }
}
