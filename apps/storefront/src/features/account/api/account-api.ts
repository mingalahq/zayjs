import type { StoreAuthUser } from "@zay/js-sdk";
import type {
  CreateCustomerAddressInput,
  CustomerDTO,
  UpdateCustomerAddressInput,
  UpdateCustomerInput,
} from "@zay/types";
import { getStoreSdk } from "@/shared/api/client";

export type { StoreAuthUser };

export const accountApi = {
  async getSession(): Promise<StoreAuthUser | null> {
    try {
      const data = await getStoreSdk().auth.store.getSession({ cache: "no-store" });
      return data.user ?? null;
    } catch {
      return null;
    }
  },

  signIn(payload: { email: string; password: string }) {
    return getStoreSdk().auth.store.signIn(payload, { cache: "no-store" });
  },

  signUp(payload: { name: string; email: string; password: string }) {
    return getStoreSdk().auth.store.signUp(payload, { cache: "no-store" });
  },

  signOut() {
    return getStoreSdk().auth.store.signOut({ cache: "no-store" });
  },

  requestPasswordReset(payload: { email: string; redirectTo: string }) {
    return getStoreSdk().auth.store.requestPasswordReset(payload, { cache: "no-store" });
  },

  resetPassword(payload: { token: string; newPassword: string }) {
    return getStoreSdk().auth.store.resetPassword(payload, { cache: "no-store" });
  },

  async getCustomerProfile(): Promise<CustomerDTO | null> {
    try {
      const data = await getStoreSdk().store.customers.retrieveMe({ cache: "no-store" });
      return data.customer ?? null;
    } catch {
      return null;
    }
  },

  updateCustomerProfile(payload: UpdateCustomerInput) {
    return getStoreSdk().store.customers.updateMe(payload, { cache: "no-store" });
  },

  addAddress(payload: CreateCustomerAddressInput) {
    return getStoreSdk().store.customers.addAddress(payload, { cache: "no-store" });
  },

  updateAddress(addressId: string, payload: UpdateCustomerAddressInput) {
    return getStoreSdk().store.customers.updateAddress(addressId, payload, {
      cache: "no-store",
    });
  },

  deleteAddress(addressId: string) {
    return getStoreSdk().store.customers.deleteAddress(addressId, { cache: "no-store" });
  },

  listMyOrders(params: { limit?: number; offset?: number } = {}) {
    return getStoreSdk().store.orders.listMine({
      cache: "no-store",
      limit: params.limit,
      offset: params.offset,
    });
  },
};
