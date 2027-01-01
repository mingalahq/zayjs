import type {
  CreateFulfillmentSetInput,
  CreateInviteInput,
  CreateServiceZoneInput,
  CreateShippingOptionInput,
  CreateShippingProfileInput,
  CreateTaxRateInput,
  CreateTaxRegionInput,
  UpdateTaxRegionInput,
} from "@zay/types";
import { adminSdk } from "@/shared/api/client";
import type { SettingsListParams } from "./settings.api";

export const operationsApi = {
  // Team Users & Invites
  listUsers(params: SettingsListParams = {}) {
    return adminSdk.admin.users.list(params);
  },

  updateUserRoles(id: string, roleIds: string[]) {
    return adminSdk.admin.users.updateRoles(id, { roleIds });
  },

  deleteUser(id: string) {
    return adminSdk.admin.users.delete(id);
  },

  listInvites(params: SettingsListParams = {}) {
    return adminSdk.admin.invites.list(params);
  },

  createInvite(payload: CreateInviteInput) {
    return adminSdk.admin.invites.create(payload);
  },

  deleteInvite(id: string) {
    return adminSdk.admin.invites.delete(id);
  },

  // Tax Regions & Rates
  listTaxRegions(params: SettingsListParams = {}) {
    return adminSdk.admin.taxes.listRegions(params);
  },

  createTaxRegion(payload: CreateTaxRegionInput) {
    return adminSdk.admin.taxes.createRegion(payload);
  },

  updateTaxRegion(id: string, payload: UpdateTaxRegionInput) {
    return adminSdk.admin.taxes.updateRegion(id, payload);
  },

  deleteTaxRegion(id: string) {
    return adminSdk.admin.taxes.deleteRegion(id);
  },

  createTaxRate(regionId: string, payload: CreateTaxRateInput) {
    return adminSdk.admin.taxes.createRate(regionId, payload);
  },

  deleteTaxRate(regionId: string, rateId: string) {
    return adminSdk.admin.taxes.deleteRate(regionId, rateId);
  },

  // Shipping Profiles, Fulfillment Sets, Service Zones & Shipping Options
  listShippingProfiles() {
    return adminSdk.admin.shipping.listProfiles();
  },

  createShippingProfile(payload: CreateShippingProfileInput) {
    return adminSdk.admin.shipping.createProfile(payload);
  },

  deleteShippingProfile(id: string) {
    return adminSdk.admin.shipping.deleteProfile(id);
  },

  listFulfillmentSets() {
    return adminSdk.admin.shipping.listFulfillmentSets();
  },

  createFulfillmentSet(payload: CreateFulfillmentSetInput & { stockLocationId?: string }) {
    return adminSdk.admin.shipping.createFulfillmentSet(payload);
  },

  deleteFulfillmentSet(id: string) {
    return adminSdk.admin.shipping.deleteFulfillmentSet(id);
  },

  createServiceZone(fulfillmentSetId: string, payload: CreateServiceZoneInput) {
    return adminSdk.admin.shipping.createServiceZone(fulfillmentSetId, payload);
  },

  deleteServiceZone(fulfillmentSetId: string, zoneId: string) {
    return adminSdk.admin.shipping.deleteServiceZone(fulfillmentSetId, zoneId);
  },

  createShippingOption(payload: CreateShippingOptionInput) {
    return adminSdk.admin.shipping.createOption(payload);
  },

  deleteShippingOption(id: string) {
    return adminSdk.admin.shipping.deleteOption(id);
  },
};
