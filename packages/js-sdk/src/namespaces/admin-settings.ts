import type {
  CreateFulfillmentSetInput,
  CreateRegionInput,
  CreateSalesChannelInput,
  CreateServiceZoneInput,
  CreateShippingOptionInput,
  CreateShippingProfileInput,
  CreateTaxRateInput,
  CreateTaxRegionInput,
  FulfillmentSetDTO,
  RegionDTO,
  SalesChannelDTO,
  ServiceZoneDTO,
  ShippingOptionDTO,
  ShippingProfileDTO,
  StoreSettingsDTO,
  TaxRateDTO,
  TaxRegionDTO,
  UpdateStoreInput,
  UpdateTaxRegionInput,
} from "@zay/types";
import type { ZayHttpClient } from "../client.js";
import type { ZayRequestOptions } from "../types.js";
import { type AdminListQuery, getListQuery } from "./admin-list-query.js";
import type { UploadedFileDTO } from "./admin-types.js";

export function createAdminSettingsNamespace(client: ZayHttpClient) {
  return {
    regions: {
      list(paramsOrOptions: AdminListQuery | ZayRequestOptions = {}, options?: ZayRequestOptions) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ regions: RegionDTO[]; count: number }>("/admin/regions", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },

      create(payload: CreateRegionInput, options?: ZayRequestOptions) {
        return client.post<{ region: RegionDTO }>("/admin/regions", payload, options);
      },

      update(id: string, payload: Partial<CreateRegionInput>, options?: ZayRequestOptions) {
        return client.patch<{ region: RegionDTO }>(
          `/admin/regions/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/regions/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    salesChannels: {
      list(paramsOrOptions: AdminListQuery | ZayRequestOptions = {}, options?: ZayRequestOptions) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ sales_channels: SalesChannelDTO[]; count: number }>(
          "/admin/sales-channels",
          {
            ...requestOptions,
            query: { ...params, ...requestOptions?.query },
          },
        );
      },

      create(payload: CreateSalesChannelInput, options?: ZayRequestOptions) {
        return client.post<{ sales_channel: SalesChannelDTO }>(
          "/admin/sales-channels",
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/sales-channels/${encodeURIComponent(id)}`,
          options,
        );
      },

      updateProducts(
        channelId: string,
        payload: { add?: string[]; remove?: string[] },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ sales_channel: SalesChannelDTO; added: number; removed: number }>(
          `/admin/sales-channels/${encodeURIComponent(channelId)}/products`,
          payload,
          options,
        );
      },
    },

    shipping: {
      listProfiles(options?: ZayRequestOptions) {
        return client.get<{ shipping_profiles: ShippingProfileDTO[]; count: number }>(
          "/admin/shipping-profiles",
          options,
        );
      },

      createProfile(payload: CreateShippingProfileInput, options?: ZayRequestOptions) {
        return client.post<{ shipping_profile: ShippingProfileDTO }>(
          "/admin/shipping-profiles",
          payload,
          options,
        );
      },

      deleteProfile(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/shipping-profiles/${encodeURIComponent(id)}`,
          options,
        );
      },

      listFulfillmentSets(options?: ZayRequestOptions) {
        return client.get<{ fulfillment_sets: FulfillmentSetDTO[]; count: number }>(
          "/admin/fulfillment-sets",
          options,
        );
      },

      createFulfillmentSet(
        payload: CreateFulfillmentSetInput & { stockLocationId?: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ fulfillment_set: FulfillmentSetDTO }>(
          "/admin/fulfillment-sets",
          payload,
          options,
        );
      },

      deleteFulfillmentSet(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/fulfillment-sets/${encodeURIComponent(id)}`,
          options,
        );
      },

      createServiceZone(
        fulfillmentSetId: string,
        payload: CreateServiceZoneInput,
        options?: ZayRequestOptions,
      ) {
        return client.post<{ service_zone: ServiceZoneDTO }>(
          `/admin/fulfillment-sets/${encodeURIComponent(fulfillmentSetId)}/service-zones`,
          payload,
          options,
        );
      },

      deleteServiceZone(fulfillmentSetId: string, zoneId: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/fulfillment-sets/${encodeURIComponent(fulfillmentSetId)}/service-zones/${encodeURIComponent(zoneId)}`,
          options,
        );
      },

      listOptions(options?: ZayRequestOptions) {
        return client.get<{ shipping_options: ShippingOptionDTO[] }>(
          "/admin/shipping-options",
          options,
        );
      },

      createOption(payload: CreateShippingOptionInput, options?: ZayRequestOptions) {
        return client.post<{ shipping_option: ShippingOptionDTO }>(
          "/admin/shipping-options",
          payload,
          options,
        );
      },

      deleteOption(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/shipping-options/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    taxes: {
      listRegions(
        paramsOrOptions: AdminListQuery | ZayRequestOptions = {},
        options?: ZayRequestOptions,
      ) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ tax_regions: TaxRegionDTO[]; count: number }>("/admin/tax-regions", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },

      createRegion(payload: CreateTaxRegionInput, options?: ZayRequestOptions) {
        return client.post<{ tax_region: TaxRegionDTO }>("/admin/tax-regions", payload, options);
      },

      updateRegion(id: string, payload: UpdateTaxRegionInput, options?: ZayRequestOptions) {
        return client.patch<{ tax_region: TaxRegionDTO }>(
          `/admin/tax-regions/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      deleteRegion(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/tax-regions/${encodeURIComponent(id)}`,
          options,
        );
      },

      createRate(regionId: string, payload: CreateTaxRateInput, options?: ZayRequestOptions) {
        return client.post<{ tax_rate: TaxRateDTO }>(
          `/admin/tax-regions/${encodeURIComponent(regionId)}/rates`,
          payload,
          options,
        );
      },

      deleteRate(regionId: string, rateId: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/tax-regions/${encodeURIComponent(regionId)}/rates/${encodeURIComponent(rateId)}`,
          options,
        );
      },
    },

    settings: {
      retrieveStore(options?: ZayRequestOptions) {
        return client.get<{ store: StoreSettingsDTO }>("/admin/store", options);
      },

      updateStore(payload: UpdateStoreInput, options?: ZayRequestOptions) {
        return client.patch<{ store: StoreSettingsDTO }>("/admin/store", payload, options);
      },
    },

    uploads: {
      upload(file: Blob, folder = "products", options?: ZayRequestOptions) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("folder", folder);

        return client.post<{ file: UploadedFileDTO }>("/admin/uploads", formData, options);
      },
    },
  };
}
