import type {
  CreateProductCategoryInput,
  CreateProductCollectionInput,
  CreateProductInput,
  ProductCategoryDTO,
  ProductCollectionDTO,
  ProductDTO,
  ProductTagDTO,
  ProductTypeDTO,
  ProductVariantDTO,
  UpdateProductInput,
} from "@zay/types";
import type { ZayHttpClient } from "../client.js";
import type { ZayRequestOptions } from "../types.js";

export function createAdminCatalogNamespace(client: ZayHttpClient) {
  return {
    products: {
      list(
        params: {
          q?: string;
          status?: string;
          sales_channel_id?: string;
          collection_id?: string;
          created_after?: string;
          created_before?: string;
          updated_after?: string;
          updated_before?: string;
          currency_code?: string;
          limit?: number;
          offset?: number;
          sort?: string;
          direction?: "asc" | "desc";
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ products: ProductDTO[]; count: number }>("/admin/products", {
          ...options,
          query: { ...params, ...options?.query },
        });
      },

      retrieve(id: string, options?: ZayRequestOptions) {
        return client.get<{ product: ProductDTO }>(
          `/admin/products/${encodeURIComponent(id)}`,
          options,
        );
      },

      create(
        payload: CreateProductInput & { autoCreateInventory?: boolean },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ product: ProductDTO }>("/admin/products", payload, options);
      },

      update(id: string, payload: UpdateProductInput, options?: ZayRequestOptions) {
        return client.patch<{ product: ProductDTO }>(
          `/admin/products/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/products/${encodeURIComponent(id)}`,
          options,
        );
      },

      addVariant(
        productId: string,
        payload: {
          title: string;
          sku: string | null;
          prices: Array<{ currencyCode: string; amount: number }>;
        },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ variant: ProductVariantDTO }>(
          `/admin/products/${encodeURIComponent(productId)}/variants`,
          payload,
          options,
        );
      },

      replaceVariantPrices(
        productId: string,
        variantId: string,
        payload: { prices: Array<{ currencyCode: string; amount: number }> },
        options?: ZayRequestOptions,
      ) {
        return client.put<Record<string, unknown>>(
          `/admin/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}/prices`,
          payload,
          options,
        );
      },
    },

    collections: {
      list(
        params: {
          q?: string;
          limit?: number;
          offset?: number;
          sort?: string;
          direction?: "asc" | "desc";
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ collections: ProductCollectionDTO[]; count: number }>(
          "/admin/collections",
          { ...options, query: { ...params, ...options?.query } },
        );
      },

      create(payload: CreateProductCollectionInput, options?: ZayRequestOptions) {
        return client.post<{ collection: ProductCollectionDTO }>(
          "/admin/collections",
          payload,
          options,
        );
      },

      update(
        id: string,
        payload: Partial<CreateProductCollectionInput>,
        options?: ZayRequestOptions,
      ) {
        return client.patch<{ collection: ProductCollectionDTO }>(
          `/admin/collections/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/collections/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    categories: {
      list(
        params: {
          q?: string;
          limit?: number;
          offset?: number;
          sort?: string;
          direction?: "asc" | "desc";
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ product_categories: ProductCategoryDTO[]; count: number }>(
          "/admin/product-categories",
          { ...options, query: { ...params, ...options?.query } },
        );
      },

      create(payload: CreateProductCategoryInput, options?: ZayRequestOptions) {
        return client.post<{ product_category: ProductCategoryDTO }>(
          "/admin/product-categories",
          payload,
          options,
        );
      },

      update(
        id: string,
        payload: Partial<CreateProductCategoryInput>,
        options?: ZayRequestOptions,
      ) {
        return client.patch<{ product_category: ProductCategoryDTO }>(
          `/admin/product-categories/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/product-categories/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    productTypes: {
      list(options?: ZayRequestOptions) {
        return client.get<{ product_types: ProductTypeDTO[] }>("/admin/product-types", options);
      },

      create(payload: { value: string }, options?: ZayRequestOptions) {
        return client.post<{ product_type: ProductTypeDTO }>(
          "/admin/product-types",
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/product-types/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    productTags: {
      list(options?: ZayRequestOptions) {
        return client.get<{ product_tags: ProductTagDTO[] }>("/admin/product-tags", options);
      },

      create(payload: { value: string }, options?: ZayRequestOptions) {
        return client.post<{ product_tag: ProductTagDTO }>("/admin/product-tags", payload, options);
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/product-tags/${encodeURIComponent(id)}`,
          options,
        );
      },
    },
  };
}
