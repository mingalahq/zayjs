import { useQuery } from "@tanstack/react-query";
import type {
  CreateCampaignInput,
  CreateDraftOrderInput,
  CreateRefundReasonInput,
  CreateReturnReasonInput,
} from "@zay/types";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import {
  type CampaignsListParams,
  catalogAndOperationsApi,
} from "../api/catalog-and-operations.api";

export function useProductTypesAndTags() {
  const typesQuery = useQuery({
    queryKey: queryKeys.settings.productTypes(),
    queryFn: catalogAndOperationsApi.listProductTypes,
  });
  const tagsQuery = useQuery({
    queryKey: queryKeys.settings.productTags(),
    queryFn: catalogAndOperationsApi.listProductTags,
  });

  return { typesQuery, tagsQuery };
}

export function useCatalogTaxonomyMutations() {
  const createType = useAppMutation({
    mutationFn: catalogAndOperationsApi.createProductType,
    invalidateKeys: [queryKeys.settings.productTypes()],
    successMessage: "Product type added successfully.",
    errorMessage: "Unable to add product type.",
  });

  const deleteType = useAppMutation({
    mutationFn: catalogAndOperationsApi.deleteProductType,
    invalidateKeys: [queryKeys.settings.productTypes()],
    successMessage: "Product type removed successfully.",
    errorMessage: "Unable to remove product type.",
  });

  const createTag = useAppMutation({
    mutationFn: catalogAndOperationsApi.createProductTag,
    invalidateKeys: [queryKeys.settings.productTags()],
    successMessage: "Product tag added successfully.",
    errorMessage: "Unable to add product tag.",
  });

  const deleteTag = useAppMutation({
    mutationFn: catalogAndOperationsApi.deleteProductTag,
    invalidateKeys: [queryKeys.settings.productTags()],
    successMessage: "Product tag removed successfully.",
    errorMessage: "Unable to remove product tag.",
  });

  return { createType, deleteType, createTag, deleteTag };
}

export function useCampaigns(params: CampaignsListParams) {
  return useQuery({
    queryKey: [...queryKeys.settings.campaigns(), params],
    queryFn: () => catalogAndOperationsApi.listCampaigns(params),
  });
}

export function useCampaignMutations() {
  const createMutation = useAppMutation({
    mutationFn: (payload: CreateCampaignInput) => catalogAndOperationsApi.createCampaign(payload),
    invalidateKeys: [queryKeys.settings.campaigns()],
    successMessage: "Campaign created successfully.",
    errorMessage: "Unable to create campaign.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: catalogAndOperationsApi.deleteCampaign,
    invalidateKeys: [queryKeys.settings.campaigns()],
    successMessage: "Campaign deleted successfully.",
    errorMessage: "Unable to delete campaign.",
  });

  return { createMutation, deleteMutation };
}

export function useDraftOrders(params: { limit?: number; offset?: number; q?: string } = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.draftOrders(), params],
    queryFn: () => catalogAndOperationsApi.listDraftOrders(params),
  });
}

export function useDraftOrderMutations() {
  const invalidateKeys = [queryKeys.settings.draftOrders(), queryKeys.orders.all()];

  const createMutation = useAppMutation({
    mutationFn: (payload: CreateDraftOrderInput) =>
      catalogAndOperationsApi.createDraftOrder(payload),
    invalidateKeys,
    successMessage: "Draft order created successfully.",
    errorMessage: "Unable to create draft order.",
  });

  const convertMutation = useAppMutation({
    mutationFn: catalogAndOperationsApi.convertDraftOrder,
    invalidateKeys,
    successMessage: "Draft order converted successfully.",
    errorMessage: "Unable to convert draft order.",
  });

  const cancelMutation = useAppMutation({
    mutationFn: catalogAndOperationsApi.cancelDraftOrder,
    invalidateKeys,
    successMessage: "Draft order canceled.",
    errorMessage: "Unable to cancel draft order.",
  });

  return { createMutation, convertMutation, cancelMutation };
}

export function useReturnAndRefundReasons() {
  const returnQuery = useQuery({
    queryKey: queryKeys.settings.returnReasons(),
    queryFn: catalogAndOperationsApi.listReturnReasons,
  });
  const refundQuery = useQuery({
    queryKey: queryKeys.settings.refundReasons(),
    queryFn: catalogAndOperationsApi.listRefundReasons,
  });

  return { returnQuery, refundQuery };
}

export function useReasonMutations() {
  const createReturnReason = useAppMutation({
    mutationFn: (payload: CreateReturnReasonInput) =>
      catalogAndOperationsApi.createReturnReason(payload),
    invalidateKeys: [queryKeys.settings.returnReasons()],
    successMessage: "Return reason added successfully.",
    errorMessage: "Unable to add return reason.",
  });

  const deleteReturnReason = useAppMutation({
    mutationFn: catalogAndOperationsApi.deleteReturnReason,
    invalidateKeys: [queryKeys.settings.returnReasons()],
    successMessage: "Return reason removed successfully.",
    errorMessage: "Unable to remove return reason.",
  });

  const createRefundReason = useAppMutation({
    mutationFn: (payload: CreateRefundReasonInput) =>
      catalogAndOperationsApi.createRefundReason(payload),
    invalidateKeys: [queryKeys.settings.refundReasons()],
    successMessage: "Refund reason added successfully.",
    errorMessage: "Unable to add refund reason.",
  });

  const deleteRefundReason = useAppMutation({
    mutationFn: catalogAndOperationsApi.deleteRefundReason,
    invalidateKeys: [queryKeys.settings.refundReasons()],
    successMessage: "Refund reason removed successfully.",
    errorMessage: "Unable to remove refund reason.",
  });

  return {
    createReturnReason,
    deleteReturnReason,
    createRefundReason,
    deleteRefundReason,
  };
}
