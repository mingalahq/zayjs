import type { PriceListStatus, PriceListType } from "@zay/types";
import { adminSdk } from "@/shared/api/client";

export const priceListsApi = {
  list(
    params: {
      limit?: number;
      offset?: number;
      q?: string;
      status?: string;
      type?: string;
      createdAfter?: string;
      createdBefore?: string;
      sort?: string;
      direction?: "asc" | "desc";
    } = {},
  ) {
    return adminSdk.admin.priceLists.list({
      limit: params.limit,
      offset: params.offset,
      q: params.q,
      status: params.status || undefined,
      type: params.type || undefined,
      created_after: params.createdAfter || undefined,
      created_before: params.createdBefore || undefined,
      sort: params.sort,
      direction: params.direction,
    });
  },

  retrieve(id: string) {
    return adminSdk.admin.priceLists.retrieve(id);
  },

  create(payload: {
    title: string;
    description: string | null;
    type: PriceListType;
    status: PriceListStatus;
    startsAt: string | null;
    endsAt: string | null;
  }) {
    return adminSdk.admin.priceLists.create(payload);
  },

  updateStatus(id: string, status: PriceListStatus) {
    return adminSdk.admin.priceLists.update(id, { status });
  },

  addPrices(
    id: string,
    prices: Array<{ priceSetId: string; currencyCode: string; amount: number }>,
  ) {
    return adminSdk.admin.priceLists.addPrices(id, { prices });
  },

  delete(id: string) {
    return adminSdk.admin.priceLists.delete(id);
  },
};
