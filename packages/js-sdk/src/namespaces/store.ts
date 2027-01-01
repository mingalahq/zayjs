import type {
  CartDTO,
  CreateCustomerAddressInput,
  CustomerAddressDTO,
  CustomerDTO,
  OrderDTO,
  ProductCategoryDTO,
  ProductCollectionDTO,
  ProductDTO,
  RegionDTO,
  SearchResult,
  UpdateCartInput,
  UpdateCustomerAddressInput,
  UpdateCustomerInput,
} from "@zay/types";
import type { ZayHttpClient } from "../client.js";
import type { ZayRequestOptions } from "../types.js";

export interface PublicStoreConfigDTO {
  id: string;
  name: string;
  defaultCurrencyCode: string;
  supportedCurrencyCodes: string[];
  defaultRegionId: string | null;
  defaultSalesChannelId: string | null;
  pluginConfig?: Record<string, Record<string, unknown>>;
}

export interface StorePaymentProviderDTO {
  id: string;
  displayName: string;
  isDefault: boolean;
}

export interface StoreShippingOptionDTO {
  id: string;
  providerId: string;
  name: string;
  amount: number;
  currencyCode: string;
  estimatedDays: number | null;
}

export function createStoreNamespace(client: ZayHttpClient) {
  return {
    config: {
      retrieve(options?: ZayRequestOptions) {
        return client.get<{ store: PublicStoreConfigDTO }>("/store/store", options);
      },
    },

    regions: {
      list(options?: ZayRequestOptions) {
        return client.get<{ regions: RegionDTO[] }>("/store/regions", options);
      },
    },

    collections: {
      list(options?: ZayRequestOptions) {
        return client.get<{ collections: ProductCollectionDTO[] }>("/store/collections", options);
      },
    },

    categories: {
      list(options?: ZayRequestOptions) {
        return client.get<{ product_categories: ProductCategoryDTO[] }>(
          "/store/product-categories",
          options,
        );
      },
    },

    products: {
      list(
        params: {
          currencyCode?: string;
          q?: string;
          collectionId?: string;
          categoryId?: string;
          limit?: number;
          offset?: number;
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ products: ProductDTO[]; count?: number }>("/store/products", {
          ...options,
          query: {
            currency_code: params.currencyCode,
            q: params.q,
            collection_id: params.collectionId,
            category_id: params.categoryId,
            limit: params.limit,
            offset: params.offset,
            ...options?.query,
          },
        });
      },

      retrieve(id: string, params: { currencyCode?: string } = {}, options?: ZayRequestOptions) {
        return client.get<{ product: ProductDTO }>(`/store/products/${encodeURIComponent(id)}`, {
          ...options,
          query: {
            currency_code: params.currencyCode,
            ...options?.query,
          },
        });
      },
    },

    payments: {
      listProviders(options?: ZayRequestOptions) {
        return client.get<{
          payment_providers: StorePaymentProviderDTO[];
          count: number;
        }>("/store/payment-providers", options);
      },
    },

    search: {
      query(
        params: {
          q?: string;
          categoryId?: string;
          collectionId?: string;
          limit?: number;
          offset?: number;
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<SearchResult & { provider: string }>("/store/search", {
          ...options,
          query: {
            q: params.q,
            category_id: params.categoryId,
            collection_id: params.collectionId,
            limit: params.limit,
            offset: params.offset,
            ...options?.query,
          },
        });
      },
    },

    shippingOptions: {
      list(
        params: {
          regionId?: string;
          countryCode?: string;
          subtotal?: number;
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ shipping_options: StoreShippingOptionDTO[]; count: number }>(
          "/store/shipping-options",
          {
            ...options,
            query: {
              region_id: params.regionId,
              country_code: params.countryCode?.toLowerCase(),
              subtotal: params.subtotal,
              ...options?.query,
            },
          },
        );
      },
    },

    carts: {
      create(
        payload: { regionId: string; salesChannelId?: string; email?: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ cart: CartDTO }>("/store/carts", payload, options);
      },

      retrieve(cartId: string, options?: ZayRequestOptions) {
        return client.get<{ cart: CartDTO }>(`/store/carts/${encodeURIComponent(cartId)}`, options);
      },

      update(cartId: string, payload: UpdateCartInput, options?: ZayRequestOptions) {
        return client.patch<{ cart: CartDTO }>(
          `/store/carts/${encodeURIComponent(cartId)}`,
          payload,
          options,
        );
      },

      addLineItem(
        cartId: string,
        payload: { variantId: string; quantity?: number },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ cart: CartDTO }>(
          `/store/carts/${encodeURIComponent(cartId)}/line-items`,
          { variantId: payload.variantId, quantity: payload.quantity ?? 1 },
          options,
        );
      },

      updateLineItem(
        cartId: string,
        lineId: string,
        payload: { quantity: number },
        options?: ZayRequestOptions,
      ) {
        return client.patch<{ cart: CartDTO }>(
          `/store/carts/${encodeURIComponent(cartId)}/line-items/${encodeURIComponent(lineId)}`,
          payload,
          options,
        );
      },

      removeLineItem(cartId: string, lineId: string, options?: ZayRequestOptions) {
        return client.delete<{ cart: CartDTO }>(
          `/store/carts/${encodeURIComponent(cartId)}/line-items/${encodeURIComponent(lineId)}`,
          options,
        );
      },

      applyPromotion(cartId: string, payload: { code: string }, options?: ZayRequestOptions) {
        return client.post<{ cart: CartDTO }>(
          `/store/carts/${encodeURIComponent(cartId)}/promotions`,
          payload,
          options,
        );
      },

      removePromotion(cartId: string, code: string, options?: ZayRequestOptions) {
        return client.delete<{ cart: CartDTO }>(
          `/store/carts/${encodeURIComponent(cartId)}/promotions/${encodeURIComponent(code)}`,
          options,
        );
      },

      addShippingMethod(
        cartId: string,
        payload: { shippingOptionId?: string; providerId?: string; name?: string } = {},
        options?: ZayRequestOptions,
      ) {
        const body = payload.shippingOptionId
          ? {
              shippingOptionId: payload.shippingOptionId,
              ...(payload.providerId !== undefined ? { providerId: payload.providerId } : {}),
              ...(payload.name !== undefined ? { name: payload.name } : {}),
            }
          : {
              providerId: payload.providerId ?? "flat-rate",
              name: payload.name ?? "Standard Shipping",
            };

        return client.post<{ cart: CartDTO }>(
          `/store/carts/${encodeURIComponent(cartId)}/shipping-methods`,
          body,
          options,
        );
      },

      initiatePaymentSession(
        cartId: string,
        payload: { providerId?: string; metadata?: Record<string, unknown> } = {},
        options?: ZayRequestOptions,
      ) {
        return client.post<{
          payment_session: {
            sessionId: string;
            providerId: string;
            status: string;
            data: Record<string, unknown>;
          };
        }>(`/store/carts/${encodeURIComponent(cartId)}/payment-sessions`, payload, options);
      },

      complete(
        cartId: string,
        payloadOrOptions?: { paymentProviderId?: string } | ZayRequestOptions,
        maybeOptions?: ZayRequestOptions,
      ) {
        const isPayload =
          maybeOptions !== undefined ||
          (payloadOrOptions !== undefined && "paymentProviderId" in payloadOrOptions);
        const payload = isPayload
          ? (payloadOrOptions as { paymentProviderId?: string } | undefined)
          : undefined;
        const body =
          payload && payload.paymentProviderId !== undefined
            ? { paymentProviderId: payload.paymentProviderId }
            : undefined;
        const requestOptions = isPayload
          ? maybeOptions
          : (payloadOrOptions as ZayRequestOptions | undefined);

        return client.post<{ order: OrderDTO; guest_token?: string }>(
          `/store/carts/${encodeURIComponent(cartId)}/complete`,
          body,
          requestOptions,
        );
      },
    },

    orders: {
      listMine(options?: ZayRequestOptions & { limit?: number; offset?: number }) {
        const { limit, offset, ...requestOptions } = options ?? {};
        return client.get<{ orders: OrderDTO[]; count: number; limit?: number; offset?: number }>(
          "/store/orders",
          {
            ...requestOptions,
            query: {
              ...(limit !== undefined ? { limit } : {}),
              ...(offset !== undefined ? { offset } : {}),
              ...requestOptions.query,
            },
          },
        );
      },

      retrieve(id: string, options?: ZayRequestOptions & { token?: string }) {
        const { token, ...requestOptions } = options ?? {};
        const mergedOptions: ZayRequestOptions | undefined = token
          ? {
              ...requestOptions,
              headers: {
                ...requestOptions.headers,
                "x-order-token": token,
              },
            }
          : options;

        return client.get<{ order: OrderDTO }>(
          `/store/orders/${encodeURIComponent(id)}`,
          mergedOptions,
        );
      },

      lookup(payload: { orderNumber: string; email: string }, options?: ZayRequestOptions) {
        return client.post<{ orderId: string; orderToken: string }>(
          "/store/orders/lookup",
          payload,
          options,
        );
      },
    },

    customers: {
      retrieveMe(options?: ZayRequestOptions) {
        return client.get<{ customer: CustomerDTO }>("/store/customers/me", options);
      },

      updateMe(payload: UpdateCustomerInput, options?: ZayRequestOptions) {
        return client.patch<{ customer: CustomerDTO }>("/store/customers/me", payload, options);
      },

      addAddress(payload: CreateCustomerAddressInput, options?: ZayRequestOptions) {
        return client.post<{ address: CustomerAddressDTO }>(
          "/store/customers/me/addresses",
          payload,
          options,
        );
      },

      updateAddress(
        addressId: string,
        payload: UpdateCustomerAddressInput,
        options?: ZayRequestOptions,
      ) {
        return client.patch<{ address: CustomerAddressDTO }>(
          `/store/customers/me/addresses/${encodeURIComponent(addressId)}`,
          payload,
          options,
        );
      },

      deleteAddress(addressId: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/store/customers/me/addresses/${encodeURIComponent(addressId)}`,
          options,
        );
      },
    },
  };
}

export type StoreNamespace = ReturnType<typeof createStoreNamespace>;
