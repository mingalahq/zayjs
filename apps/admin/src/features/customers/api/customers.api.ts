import { adminSdk } from "@/shared/api/client";

export const customersApi = {
  list(
    params: {
      q?: string;
      hasAccount?: string;
      createdAfter?: string;
      createdBefore?: string;
      updatedAfter?: string;
      updatedBefore?: string;
      limit?: number;
      offset?: number;
      sort?: string;
      direction?: "asc" | "desc";
    } = {},
  ) {
    return adminSdk.admin.customers.list({
      limit: params.limit ?? 20,
      offset: params.offset ?? 0,
      q: params.q,
      has_account: params.hasAccount || undefined,
      created_after: params.createdAfter || undefined,
      created_before: params.createdBefore || undefined,
      updated_after: params.updatedAfter || undefined,
      updated_before: params.updatedBefore || undefined,
      sort: params.sort,
      direction: params.direction,
    });
  },

  retrieve(id: string) {
    return adminSdk.admin.customers.retrieve(id);
  },

  create(payload: {
    email: string;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    companyName: string | null;
  }) {
    return adminSdk.admin.customers.create(payload);
  },

  update(
    id: string,
    payload: {
      firstName: string | null;
      lastName: string | null;
      phone: string | null;
      companyName: string | null;
    },
  ) {
    return adminSdk.admin.customers.update(id, payload);
  },

  delete(id: string) {
    return adminSdk.admin.customers.delete(id);
  },

  addAddress(
    customerId: string,
    payload: {
      addressName: string | null;
      address1: string;
      city: string;
      countryCode: string;
      postalCode: string | null;
      isDefaultShipping: boolean;
    },
  ) {
    return adminSdk.admin.customers.addAddress(customerId, payload);
  },

  listGroups(params: { q?: string; sort?: string; direction?: "asc" | "desc" } = {}) {
    return adminSdk.admin.customers.listGroups(params);
  },

  createGroup(name: string) {
    return adminSdk.admin.customers.createGroup({ name });
  },

  assignToGroup(groupId: string, customerIds: string[]) {
    return adminSdk.admin.customers.addGroupCustomers(groupId, { add: customerIds });
  },
};
