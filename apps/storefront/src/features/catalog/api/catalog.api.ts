import { STOREFRONT_DEFAULTS } from "@zay/config/client";
import type { PublicStoreConfigDTO, StoreShippingOptionDTO } from "@zay/js-sdk";
import type { ProductCategoryDTO, ProductCollectionDTO, ProductDTO, RegionDTO } from "@zay/types";
import { getStoreSdk, STORE_API_URL, ZayApiError } from "@/shared/api/client";

export type PublicStoreConfig = PublicStoreConfigDTO;
export type ShippingOptionDTO = StoreShippingOptionDTO;

export const catalogApi = {
  async fetchStoreConfig(baseUrl = STORE_API_URL): Promise<PublicStoreConfig | null> {
    try {
      const data = await getStoreSdk(baseUrl).store.config.retrieve({ cache: "no-store" });
      return data.store ?? null;
    } catch {
      return null;
    }
  },

  async fetchRegions(baseUrl = STORE_API_URL): Promise<RegionDTO[]> {
    try {
      const data = await getStoreSdk(baseUrl).store.regions.list({ cache: "no-store" });
      return data.regions ?? [];
    } catch {
      return [];
    }
  },

  async fetchCollections(baseUrl = STORE_API_URL): Promise<ProductCollectionDTO[]> {
    try {
      const data = await getStoreSdk(baseUrl).store.collections.list({
        cache: "no-store",
      });

      return data.collections ?? [];
    } catch {
      return [];
    }
  },

  async fetchCategories(baseUrl = STORE_API_URL): Promise<ProductCategoryDTO[]> {
    try {
      const data = await getStoreSdk(baseUrl).store.categories.list({
        cache: "no-store",
      });

      return data.product_categories ?? [];
    } catch {
      return [];
    }
  },

  async fetchShippingOptions(
    regionId?: string,
    baseUrl = STORE_API_URL,
  ): Promise<ShippingOptionDTO[]> {
    try {
      const data = await getStoreSdk(baseUrl).store.shippingOptions.list(
        { regionId },
        { cache: "no-store" },
      );

      return data.shipping_options ?? [];
    } catch {
      return [];
    }
  },

  async fetchProducts(
    currencyCode: string = STOREFRONT_DEFAULTS.currencyCode,
    baseUrl = STORE_API_URL,
    params: { limit?: number; offset?: number; q?: string; collectionId?: string } = {},
  ): Promise<{ products: ProductDTO[]; count: number; offline: boolean }> {
    try {
      const data = await getStoreSdk(baseUrl).store.products.list(
        {
          currencyCode,
          limit: params.limit,
          offset: params.offset,
          q: params.q,
          collectionId: params.collectionId,
        },
        { cache: "no-store" },
      );
      const products = data.products ?? [];

      return { products, count: data.count ?? products.length, offline: false };
    } catch {
      return { products: [], count: 0, offline: true };
    }
  },

  async fetchProduct(
    id: string,
    currencyCode: string = STOREFRONT_DEFAULTS.currencyCode,
    baseUrl = STORE_API_URL,
  ): Promise<ProductDTO | null> {
    try {
      const data = await getStoreSdk(baseUrl).store.products.retrieve(
        id,
        { currencyCode },
        { cache: "no-store" },
      );

      return data.product ?? null;
    } catch (err) {
      if (err instanceof ZayApiError && err.status === 404) {
        return null;
      }

      throw err;
    }
  },
};
