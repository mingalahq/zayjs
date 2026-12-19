import type {
  CreateCampaignInput,
  CreateDraftOrderInput,
  CreateRefundReasonInput,
  CreateReturnReasonInput,
} from "@zay/types";
import { adminSdk } from "@/shared/api/client";

export interface CampaignsListParams {
  q?: string;
  sort?: string;
  direction?: "asc" | "desc";
}

export const catalogAndOperationsApi = {
  // Product Types & Tags
  listProductTypes() {
    return adminSdk.admin.productTypes.list();
  },
  createProductType(value: string) {
    return adminSdk.admin.productTypes.create({ value });
  },
  deleteProductType(id: string) {
    return adminSdk.admin.productTypes.delete(id);
  },

  listProductTags() {
    return adminSdk.admin.productTags.list();
  },
  createProductTag(value: string) {
    return adminSdk.admin.productTags.create({ value });
  },
  deleteProductTag(id: string) {
    return adminSdk.admin.productTags.delete(id);
  },

  // Campaigns
  listCampaigns(params: CampaignsListParams = {}) {
    return adminSdk.admin.campaigns.list(params);
  },
  createCampaign(payload: CreateCampaignInput) {
    return adminSdk.admin.campaigns.create(payload);
  },
  deleteCampaign(id: string) {
    return adminSdk.admin.campaigns.delete(id);
  },

  // Draft Orders
  listDraftOrders(params: { limit?: number; offset?: number; q?: string } = {}) {
    return adminSdk.admin.draftOrders.list(params);
  },
  createDraftOrder(payload: CreateDraftOrderInput) {
    return adminSdk.admin.draftOrders.create(payload);
  },
  convertDraftOrder(id: string) {
    return adminSdk.admin.draftOrders.convert(id);
  },
  cancelDraftOrder(id: string) {
    return adminSdk.admin.draftOrders.cancel(id);
  },
  deleteDraftOrder(id: string) {
    return adminSdk.admin.draftOrders.delete(id);
  },

  // Return & Refund Reasons
  listReturnReasons() {
    return adminSdk.admin.returnReasons.list();
  },
  createReturnReason(payload: CreateReturnReasonInput) {
    return adminSdk.admin.returnReasons.create(payload);
  },
  deleteReturnReason(id: string) {
    return adminSdk.admin.returnReasons.delete(id);
  },

  listRefundReasons() {
    return adminSdk.admin.refundReasons.list();
  },
  createRefundReason(payload: CreateRefundReasonInput) {
    return adminSdk.admin.refundReasons.create(payload);
  },
  deleteRefundReason(id: string) {
    return adminSdk.admin.refundReasons.delete(id);
  },
};
