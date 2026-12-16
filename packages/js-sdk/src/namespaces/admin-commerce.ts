import type {
  CampaignDTO,
  CreateCampaignInput,
  CreateCustomerAddressInput,
  CreateCustomerInput,
  CreatePriceListInput,
  CreatePromotionInput,
  CreateStockLocationInput,
  CustomerAddressDTO,
  CustomerDTO,
  CustomerGroupDTO,
  InventoryItemDTO,
  PriceListDTO,
  PromotionDTO,
  ReservationItemDTO,
  StockLocationDTO,
  UpdateCustomerInput,
  UpdatePromotionInput,
} from "@zay/types";
import type { ZayHttpClient } from "../client.js";
import type { ZayRequestOptions } from "../types.js";

export function createAdminCommerceNamespace(client: ZayHttpClient) {
  return {
    customers: {
      list(
        params: { q?: string; limit?: number; offset?: number } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ customers: CustomerDTO[]; count: number }>("/admin/customers", {
          ...options,
          query: { ...params, ...options?.query },
        });
      },

      retrieve(id: string, options?: ZayRequestOptions) {
        return client.get<{ customer: CustomerDTO }>(
          `/admin/customers/${encodeURIComponent(id)}`,
          options,
        );
      },

      create(payload: CreateCustomerInput, options?: ZayRequestOptions) {
        return client.post<{ customer: CustomerDTO }>("/admin/customers", payload, options);
      },

      update(id: string, payload: UpdateCustomerInput, options?: ZayRequestOptions) {
        return client.patch<{ customer: CustomerDTO }>(
          `/admin/customers/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      addAddress(
        customerId: string,
        payload: CreateCustomerAddressInput,
        options?: ZayRequestOptions,
      ) {
        return client.post<{ address: CustomerAddressDTO }>(
          `/admin/customers/${encodeURIComponent(customerId)}/addresses`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/customers/${encodeURIComponent(id)}`,
          options,
        );
      },

      listGroups(options?: ZayRequestOptions) {
        return client.get<{ customer_groups: CustomerGroupDTO[] }>(
          "/admin/customers/groups",
          options,
        );
      },

      createGroup(payload: { name: string }, options?: ZayRequestOptions) {
        return client.post<{ customer_group: CustomerGroupDTO }>(
          "/admin/customers/groups",
          payload,
          options,
        );
      },

      addGroupCustomers(groupId: string, payload: { add: string[] }, options?: ZayRequestOptions) {
        return client.post<Record<string, unknown>>(
          `/admin/customers/groups/${encodeURIComponent(groupId)}/customers`,
          payload,
          options,
        );
      },
    },

    inventory: {
      listItems(
        params: { q?: string; limit?: number; offset?: number } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ inventory_items: InventoryItemDTO[] }>("/admin/inventory-items", {
          ...options,
          query: { ...params, ...options?.query },
        });
      },

      createItem(
        payload: {
          sku: string | null;
          title: string | null;
          requiresShipping: boolean;
          variantId?: string;
        },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ inventory_item: InventoryItemDTO }>(
          "/admin/inventory-items",
          payload,
          options,
        );
      },

      deleteItem(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/inventory-items/${encodeURIComponent(id)}`,
          options,
        );
      },

      upsertLevel(
        itemId: string,
        payload: { locationId: string; stockedQuantity: number; incomingQuantity: number },
        options?: ZayRequestOptions,
      ) {
        return client.post<Record<string, unknown>>(
          `/admin/inventory-items/${encodeURIComponent(itemId)}/location-levels`,
          payload,
          options,
        );
      },

      adjustLevel(
        itemId: string,
        locationId: string,
        payload: { delta: number },
        options?: ZayRequestOptions,
      ) {
        return client.patch<Record<string, unknown>>(
          `/admin/inventory-items/${encodeURIComponent(itemId)}/location-levels/${encodeURIComponent(locationId)}`,
          payload,
          options,
        );
      },

      listReservations(options?: ZayRequestOptions) {
        return client.get<{ reservations: ReservationItemDTO[] }>("/admin/reservations", options);
      },

      createReservation(
        payload: {
          inventoryItemId: string;
          locationId: string;
          quantity: number;
          description: string | null;
          allowBackorder: boolean;
        },
        options?: ZayRequestOptions,
      ) {
        return client.post<Record<string, unknown>>("/admin/reservations", payload, options);
      },

      releaseReservation(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/reservations/${encodeURIComponent(id)}`,
          options,
        );
      },

      listLocations(options?: ZayRequestOptions) {
        return client.get<{
          stock_locations: Array<StockLocationDTO & { salesChannelIds?: string[] }>;
        }>("/admin/stock-locations", options);
      },

      createLocation(payload: CreateStockLocationInput, options?: ZayRequestOptions) {
        return client.post<{ stock_location: StockLocationDTO }>(
          "/admin/stock-locations",
          payload,
          options,
        );
      },

      deleteLocation(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/stock-locations/${encodeURIComponent(id)}`,
          options,
        );
      },

      updateLocationSalesChannels(
        locationId: string,
        payload: {
          add?: Array<string | { salesChannelId: string; priority?: number }>;
          remove?: string[];
        },
        options?: ZayRequestOptions,
      ) {
        return client.post<{
          stock_location: StockLocationDTO;
          added: number;
          removed: number;
        }>(
          `/admin/stock-locations/${encodeURIComponent(locationId)}/sales-channels`,
          payload,
          options,
        );
      },
    },

    promotions: {
      list(
        options?: ZayRequestOptions & {
          limit?: number;
          offset?: number;
          q?: string;
          status?: string;
        },
      ) {
        const { limit, offset, q, status, ...requestOptions } = options ?? {};
        return client.get<{
          promotions: PromotionDTO[];
          count?: number;
          limit?: number;
          offset?: number;
        }>("/admin/promotions", {
          ...requestOptions,
          query: {
            ...(limit !== undefined ? { limit } : {}),
            ...(offset !== undefined ? { offset } : {}),
            ...(q ? { q } : {}),
            ...(status ? { status } : {}),
            ...requestOptions.query,
          },
        });
      },

      create(payload: CreatePromotionInput, options?: ZayRequestOptions) {
        return client.post<{ promotion: PromotionDTO }>("/admin/promotions", payload, options);
      },

      update(id: string, payload: UpdatePromotionInput, options?: ZayRequestOptions) {
        return client.patch<{ promotion: PromotionDTO }>(
          `/admin/promotions/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/promotions/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    priceLists: {
      list(options?: ZayRequestOptions & { limit?: number; offset?: number; q?: string }) {
        const { limit, offset, q, ...requestOptions } = options ?? {};
        return client.get<{
          price_lists: PriceListDTO[];
          count?: number;
          limit?: number;
          offset?: number;
        }>("/admin/price-lists", {
          ...requestOptions,
          query: {
            ...(limit !== undefined ? { limit } : {}),
            ...(offset !== undefined ? { offset } : {}),
            ...(q ? { q } : {}),
            ...requestOptions.query,
          },
        });
      },

      retrieve(id: string, options?: ZayRequestOptions) {
        return client.get<{ price_list: PriceListDTO }>(
          `/admin/price-lists/${encodeURIComponent(id)}`,
          options,
        );
      },

      create(payload: CreatePriceListInput, options?: ZayRequestOptions) {
        return client.post<{ price_list: PriceListDTO }>("/admin/price-lists", payload, options);
      },

      update(id: string, payload: Partial<CreatePriceListInput>, options?: ZayRequestOptions) {
        return client.patch<{ price_list: PriceListDTO }>(
          `/admin/price-lists/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      addPrices(
        id: string,
        payload: { prices: Array<{ priceSetId: string; currencyCode: string; amount: number }> },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ price_list: PriceListDTO }>(
          `/admin/price-lists/${encodeURIComponent(id)}/prices`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/price-lists/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    campaigns: {
      list(options?: ZayRequestOptions) {
        return client.get<{ campaigns: CampaignDTO[] }>("/admin/campaigns", options);
      },

      create(payload: CreateCampaignInput, options?: ZayRequestOptions) {
        return client.post<{ campaign: CampaignDTO }>("/admin/campaigns", payload, options);
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/campaigns/${encodeURIComponent(id)}`,
          options,
        );
      },
    },
  };
}
