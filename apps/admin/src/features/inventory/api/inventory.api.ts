import { adminSdk } from "@/shared/api/client";

export const inventoryApi = {
  listItems(params?: {
    q?: string;
    limit?: number;
    offset?: number;
    sort?: string;
    direction?: "asc" | "desc";
  }) {
    return adminSdk.admin.inventory.listItems(params);
  },

  listLocations() {
    return adminSdk.admin.inventory.listLocations();
  },

  createItem(payload: {
    sku: string | null;
    title: string | null;
    requiresShipping: boolean;
    variantId?: string;
  }) {
    return adminSdk.admin.inventory.createItem(payload);
  },

  deleteItem(id: string) {
    return adminSdk.admin.inventory.deleteItem(id);
  },

  upsertLevel(
    itemId: string,
    payload: { locationId: string; stockedQuantity: number; incomingQuantity: number },
  ) {
    return adminSdk.admin.inventory.upsertLevel(itemId, payload);
  },

  adjustLevel(itemId: string, locationId: string, delta: number) {
    return adminSdk.admin.inventory.adjustLevel(itemId, locationId, { delta });
  },

  listReservations(params: { q?: string; sort?: string; direction?: "asc" | "desc" } = {}) {
    return adminSdk.admin.inventory.listReservations(params);
  },

  createReservation(payload: {
    inventoryItemId: string;
    locationId: string;
    quantity: number;
    description: string | null;
    allowBackorder: boolean;
  }) {
    return adminSdk.admin.inventory.createReservation(payload);
  },

  releaseReservation(id: string) {
    return adminSdk.admin.inventory.releaseReservation(id);
  },
};
