import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateCampaignInput,
  CreateDraftOrderInput,
  CreateRefundReasonInput,
  CreateReturnReasonInput,
} from "@zay/types";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createType = useMutation({
    mutationFn: catalogAndOperationsApi.createProductType,
    onSuccess: () => {
      toast.success("Product type added successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.productTypes() });
    },
    onError: (err) =>
      toast.error("Unable to add product type.", { description: getErrorMessage(err) }),
  });

  const deleteType = useMutation({
    mutationFn: catalogAndOperationsApi.deleteProductType,
    onSuccess: () => {
      toast.success("Product type removed successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.productTypes() });
    },
    onError: (err) =>
      toast.error("Unable to remove product type.", { description: getErrorMessage(err) }),
  });

  const createTag = useMutation({
    mutationFn: catalogAndOperationsApi.createProductTag,
    onSuccess: () => {
      toast.success("Product tag added successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.productTags() });
    },
    onError: (err) =>
      toast.error("Unable to add product tag.", { description: getErrorMessage(err) }),
  });

  const deleteTag = useMutation({
    mutationFn: catalogAndOperationsApi.deleteProductTag,
    onSuccess: () => {
      toast.success("Product tag removed successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.productTags() });
    },
    onError: (err) =>
      toast.error("Unable to remove product tag.", { description: getErrorMessage(err) }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createMutation = useMutation({
    mutationFn: (payload: CreateCampaignInput) => catalogAndOperationsApi.createCampaign(payload),
    onSuccess: () => {
      toast.success("Campaign created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.campaigns() });
    },
    onError: (err) =>
      toast.error("Unable to create campaign.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: catalogAndOperationsApi.deleteCampaign,
    onSuccess: () => {
      toast.success("Campaign deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.campaigns() });
    },
    onError: (err) =>
      toast.error("Unable to delete campaign.", { description: getErrorMessage(err) }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.settings.draftOrders() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all() });
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateDraftOrderInput) =>
      catalogAndOperationsApi.createDraftOrder(payload),
    onSuccess: () => {
      invalidate();
      toast.success("Draft order created successfully.");
    },
    onError: (err) =>
      toast.error("Unable to create draft order.", { description: getErrorMessage(err) }),
  });

  const convertMutation = useMutation({
    mutationFn: catalogAndOperationsApi.convertDraftOrder,
    onSuccess: () => {
      invalidate();
      toast.success("Draft order converted successfully.");
    },
    onError: (err) =>
      toast.error("Unable to convert draft order.", { description: getErrorMessage(err) }),
  });

  const cancelMutation = useMutation({
    mutationFn: catalogAndOperationsApi.cancelDraftOrder,
    onSuccess: () => {
      invalidate();
      toast.info("Draft order canceled.");
    },
    onError: (err) =>
      toast.error("Unable to cancel draft order.", { description: getErrorMessage(err) }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createReturnReason = useMutation({
    mutationFn: (payload: CreateReturnReasonInput) =>
      catalogAndOperationsApi.createReturnReason(payload),
    onSuccess: () => {
      toast.success("Return reason added successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.returnReasons(),
      });
    },
    onError: (err) =>
      toast.error("Unable to add return reason.", { description: getErrorMessage(err) }),
  });

  const deleteReturnReason = useMutation({
    mutationFn: catalogAndOperationsApi.deleteReturnReason,
    onSuccess: () => {
      toast.success("Return reason removed successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.returnReasons(),
      });
    },
    onError: (err) =>
      toast.error("Unable to remove return reason.", { description: getErrorMessage(err) }),
  });

  const createRefundReason = useMutation({
    mutationFn: (payload: CreateRefundReasonInput) =>
      catalogAndOperationsApi.createRefundReason(payload),
    onSuccess: () => {
      toast.success("Refund reason added successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.refundReasons(),
      });
    },
    onError: (err) =>
      toast.error("Unable to add refund reason.", { description: getErrorMessage(err) }),
  });

  const deleteRefundReason = useMutation({
    mutationFn: catalogAndOperationsApi.deleteRefundReason,
    onSuccess: () => {
      toast.success("Refund reason removed successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.refundReasons(),
      });
    },
    onError: (err) =>
      toast.error("Unable to remove refund reason.", { description: getErrorMessage(err) }),
  });

  return {
    createReturnReason,
    deleteReturnReason,
    createRefundReason,
    deleteRefundReason,
  };
}
