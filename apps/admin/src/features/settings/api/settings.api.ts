import type { ApiKeyWithChannelsDTO, KernelMetaDTO, PublicWebhookDTO } from "@zay/js-sdk";
import type { ApiKeyType, OutboxStatus, UpdateStoreInput } from "@zay/types";
import { adminSdk } from "@/shared/api/client";

export interface SettingsListParams {
  q?: string;
  sort?: string;
  direction?: "asc" | "desc";
}

export type { ApiKeyWithChannelsDTO, KernelMetaDTO, PublicWebhookDTO };

export const settingsApi = {
  getStore() {
    return adminSdk.admin.settings.retrieveStore();
  },

  updateStore(payload: UpdateStoreInput) {
    return adminSdk.admin.settings.updateStore(payload);
  },

  listRegions() {
    return adminSdk.admin.regions.list();
  },

  listRegionsWithQuery(params: SettingsListParams) {
    return adminSdk.admin.regions.list(params);
  },

  createRegion(payload: {
    name: string;
    currencyCode: string;
    taxInclusive: boolean;
    automaticTaxes: boolean;
    countries: Array<{ iso2: string; name: string; displayName: string }>;
  }) {
    return adminSdk.admin.regions.create(payload);
  },

  updateRegion(
    id: string,
    payload: {
      name: string;
      currencyCode: string;
      taxInclusive: boolean;
      automaticTaxes: boolean;
      countries: Array<{ iso2: string; name: string; displayName: string }>;
    },
  ) {
    return adminSdk.admin.regions.update(id, payload);
  },

  deleteRegion(id: string) {
    return adminSdk.admin.regions.delete(id);
  },

  listSalesChannels() {
    return adminSdk.admin.salesChannels.list();
  },

  listSalesChannelsWithQuery(params: SettingsListParams) {
    return adminSdk.admin.salesChannels.list(params);
  },

  createSalesChannel(payload: { name: string; description: string | null; isDefault: boolean }) {
    return adminSdk.admin.salesChannels.create(payload);
  },

  deleteSalesChannel(id: string) {
    return adminSdk.admin.salesChannels.delete(id);
  },

  linkProductToChannel(channelId: string, productId: string) {
    return adminSdk.admin.salesChannels.updateProducts(channelId, { add: [productId] });
  },

  unlinkProductFromChannel(channelId: string, productId: string) {
    return adminSdk.admin.salesChannels.updateProducts(channelId, { remove: [productId] });
  },

  listLocations(params: SettingsListParams = {}) {
    return adminSdk.admin.inventory.listLocations(params);
  },

  createLocation(payload: {
    name: string;
    address: { address1: string; city: string; countryCode: string } | null;
  }) {
    return adminSdk.admin.inventory.createLocation(payload);
  },

  deleteLocation(id: string) {
    return adminSdk.admin.inventory.deleteLocation(id);
  },

  linkChannelToLocation(locationId: string, channelId: string) {
    return adminSdk.admin.inventory.updateLocationSalesChannels(locationId, { add: [channelId] });
  },

  unlinkChannelFromLocation(locationId: string, channelId: string) {
    return adminSdk.admin.inventory.updateLocationSalesChannels(locationId, {
      remove: [channelId],
    });
  },

  listRoles(params: SettingsListParams = {}) {
    return adminSdk.admin.rbac.listRoles(params);
  },

  listPermissions() {
    return adminSdk.admin.rbac.listPermissions();
  },

  createRole(payload: { name: string; description: string; permissions: string[] }) {
    return adminSdk.admin.rbac.createRole(payload);
  },

  updateRole(id: string, payload: { name: string; description: string; permissions: string[] }) {
    return adminSdk.admin.rbac.updateRole(id, payload);
  },

  deleteRole(id: string) {
    return adminSdk.admin.rbac.deleteRole(id);
  },

  listApiKeys(params: SettingsListParams = {}) {
    return adminSdk.admin.apiKeys.list(params);
  },

  createApiKey(payload: { title: string; type: ApiKeyType }) {
    return adminSdk.admin.apiKeys.create(payload);
  },

  revokeApiKey(id: string) {
    return adminSdk.admin.apiKeys.revoke(id);
  },

  syncApiKeyChannels(id: string, payload: { add: string[]; remove: string[] }) {
    return adminSdk.admin.apiKeys.updateSalesChannels(id, payload);
  },

  listWebhooks(params: SettingsListParams = {}) {
    return adminSdk.admin.webhooks.list(params);
  },

  createWebhook(payload: {
    url: string;
    events: string[];
    description?: string | null;
    isActive?: boolean;
  }) {
    return adminSdk.admin.webhooks.create(payload);
  },

  updateWebhook(
    id: string,
    payload: {
      url?: string;
      events?: string[];
      description?: string | null;
      isActive?: boolean;
    },
  ) {
    return adminSdk.admin.webhooks.update(id, payload);
  },

  deleteWebhook(id: string) {
    return adminSdk.admin.webhooks.delete(id);
  },

  listOutbox(
    params: SettingsListParams & { limit?: number; offset?: number; status?: OutboxStatus } = {},
  ) {
    return adminSdk.admin.outbox.list(params);
  },

  flushOutbox() {
    return adminSdk.admin.outbox.flush();
  },

  listWorkflowExecutions(
    params: SettingsListParams & {
      limit?: number;
      offset?: number;
      status?: string;
      createdAfter?: string;
      createdBefore?: string;
    } = {},
  ) {
    return adminSdk.admin.workflows.listExecutions({
      limit: params.limit,
      offset: params.offset,
      q: params.q,
      status: params.status || undefined,
      created_after: params.createdAfter || undefined,
      created_before: params.createdBefore || undefined,
      sort: params.sort,
      direction: params.direction,
    });
  },

  getKernelMeta() {
    return adminSdk.admin.kernel.meta();
  },

  getKernelMetaWithQuery(params: SettingsListParams) {
    return adminSdk.admin.kernel.meta(params);
  },
};
