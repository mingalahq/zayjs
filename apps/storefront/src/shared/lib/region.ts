import { STOREFRONT_DEFAULTS } from "@zay/config/client";
import type { RegionDTO } from "@zay/types";
import { cookies } from "next/headers";
import { cache } from "react";
import { catalogApi, type PublicStoreConfig } from "@/features/catalog/api/catalog.api";

export const REGION_COOKIE_NAME = STOREFRONT_DEFAULTS.regionCookieName;

export interface ResolvedStoreContext {
  storeName: string;
  store: PublicStoreConfig | null;
  regions: RegionDTO[];
  activeRegion: RegionDTO | null;
  activeCurrency: string;
}

/**
 * Resolves active store currency & region using Admin Store Settings as the source of truth
 * Resolution order:
 * 1. Explicit shopper region override from footer cookie (`zay_region_id`), if still valid
 * 2. Admin's configured `store.defaultRegionId`
 * 3. Region matching Admin's `store.defaultCurrencyCode`
 * 4. First configured region or fallback `usd`
 */
export const resolveStoreContext = cache(async (): Promise<ResolvedStoreContext> => {
  const [store, regions, cookieStore] = await Promise.all([
    catalogApi.fetchStoreConfig(),
    catalogApi.fetchRegions(),
    cookies(),
  ]);

  const cookieRegionId = cookieStore.get(REGION_COOKIE_NAME)?.value;
  const adminDefaultCurrency = store?.defaultCurrencyCode?.toLowerCase();

  const activeRegion =
    (cookieRegionId ? regions.find((r) => r.id === cookieRegionId) : undefined) ??
    (store?.defaultRegionId ? regions.find((r) => r.id === store.defaultRegionId) : undefined) ??
    (adminDefaultCurrency
      ? regions.find((r) => r.currencyCode.toLowerCase() === adminDefaultCurrency)
      : undefined) ??
    regions[0] ??
    null;

  const activeCurrency =
    activeRegion?.currencyCode?.toLowerCase() ??
    adminDefaultCurrency ??
    STOREFRONT_DEFAULTS.currencyCode;

  return {
    storeName: store?.name?.trim() || STOREFRONT_DEFAULTS.storeName,
    store,
    regions,
    activeRegion,
    activeCurrency,
  };
});
