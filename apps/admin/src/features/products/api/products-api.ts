import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { PriceDTO, ProductStatus, ProductVariantDTO } from "@zay/types";
import { adminSdk } from "@/shared/api/client";

export interface ProductsListParams {
  q?: string;
  status?: string;
  salesChannelId?: string;
  collectionId?: string;
  createdAfter?: string;
  createdBefore?: string;
  updatedAfter?: string;
  updatedBefore?: string;
  limit?: number;
  offset?: number;
  currencyCode?: string;
  sort?: string;
  direction?: "asc" | "desc";
}

export function extractVariantPrices(variant: ProductVariantDTO): PriceDTO[] {
  const raw = variant.metadata?.prices;

  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.filter(
    (entry): entry is PriceDTO =>
      typeof entry === "object" && entry !== null && "currencyCode" in entry && "amount" in entry,
  );
}

export const productsApi = {
  list(params: ProductsListParams = {}) {
    return adminSdk.admin.products.list({
      currency_code: params.currencyCode ?? ADMIN_DEFAULTS.currencyCode,
      limit: params.limit ?? 15,
      offset: params.offset ?? 0,
      q: params.q,
      status: params.status || undefined,
      sales_channel_id: params.salesChannelId || undefined,
      collection_id: params.collectionId || undefined,
      created_after: params.createdAfter || undefined,
      created_before: params.createdBefore || undefined,
      updated_after: params.updatedAfter || undefined,
      updated_before: params.updatedBefore || undefined,
      sort: params.sort,
      direction: params.direction,
    });
  },

  retrieve(id: string) {
    return adminSdk.admin.products.retrieve(id, {
      query: { currency_code: ADMIN_DEFAULTS.currencyCode },
    });
  },

  create(payload: {
    title: string;
    subtitle: string | null;
    description: string | null;
    thumbnail: string | null;
    status: "draft" | "published";
    collectionId: string | null;
    categoryIds?: string[];
    salesChannelIds: string[];
    autoCreateInventory?: boolean;
    variants: Array<{
      title: string;
      sku: string | null;
      prices: Array<{ currencyCode: string; amount: number }>;
    }>;
  }) {
    return adminSdk.admin.products.create(payload);
  },

  update(
    id: string,
    payload: {
      title?: string;
      subtitle?: string | null;
      description?: string | null;
      thumbnail?: string | null;
      status?: ProductStatus;
      collectionId?: string | null;
      categoryIds?: string[];
    },
  ) {
    return adminSdk.admin.products.update(id, payload);
  },

  delete(id: string) {
    return adminSdk.admin.products.delete(id);
  },

  addVariant(
    productId: string,
    payload: {
      title: string;
      sku: string | null;
      prices: Array<{ currencyCode: string; amount: number }>;
    },
  ) {
    return adminSdk.admin.products.addVariant(productId, payload);
  },

  replaceVariantPrices(
    productId: string,
    variantId: string,
    prices: Array<{ currencyCode: string; amount: number }>,
  ) {
    return adminSdk.admin.products.replaceVariantPrices(productId, variantId, { prices });
  },

  listCollections(
    params: {
      q?: string;
      limit?: number;
      offset?: number;
      sort?: string;
      direction?: "asc" | "desc";
    } = {},
  ) {
    return adminSdk.admin.collections.list({
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
      q: params.q,
      sort: params.sort,
      direction: params.direction,
    });
  },

  createCollection(payload: { title: string; handle?: string }) {
    return adminSdk.admin.collections.create(payload);
  },

  updateCollection(id: string, payload: { title: string; handle?: string }) {
    return adminSdk.admin.collections.update(id, payload);
  },

  deleteCollection(id: string) {
    return adminSdk.admin.collections.delete(id);
  },

  listCategories(
    params: {
      q?: string;
      limit?: number;
      offset?: number;
      sort?: string;
      direction?: "asc" | "desc";
    } = {},
  ) {
    return adminSdk.admin.categories.list({
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
      q: params.q,
      sort: params.sort,
      direction: params.direction,
    });
  },

  createCategory(payload: {
    name: string;
    handle?: string;
    parentCategoryId: string | null;
    isActive: boolean;
    isInternal: boolean;
  }) {
    return adminSdk.admin.categories.create(payload);
  },

  updateCategory(
    id: string,
    payload: {
      name: string;
      handle?: string;
      parentCategoryId: string | null;
      isActive: boolean;
      isInternal: boolean;
    },
  ) {
    return adminSdk.admin.categories.update(id, payload);
  },

  deleteCategory(id: string) {
    return adminSdk.admin.categories.delete(id);
  },

  listSalesChannels() {
    return adminSdk.admin.salesChannels.list();
  },
};
