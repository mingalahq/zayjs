import type { PromotionStatus, PromotionValueType } from "@zay/types";
import { adminSdk } from "@/shared/api/client";

export interface UpsertPromotionPayload {
  code: string;
  valueType: PromotionValueType;
  value: number;
  currencyCode: string | null;
  status: PromotionStatus;
  campaignId?: string | null;
  usageLimit?: number | null;
}

export const promotionsApi = {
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
    return adminSdk.admin.promotions.list({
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

  create(payload: UpsertPromotionPayload) {
    return adminSdk.admin.promotions.create(payload);
  },

  update(id: string, payload: Partial<UpsertPromotionPayload>) {
    return adminSdk.admin.promotions.update(id, payload);
  },

  delete(id: string) {
    return adminSdk.admin.promotions.delete(id);
  },
};
