import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PriceListStatus } from "@zay/types";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { priceListsApi } from "../api/price-lists.api";

export function usePriceLists(
  params: {
    limit?: number;
    offset?: number;
    q?: string;
    sort?: string;
    direction?: "asc" | "desc";
  } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.priceLists.all(), params],
    queryFn: () => priceListsApi.list(params),
  });
}

export function usePriceListDetail(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.priceLists.detail(id ?? ""),
    queryFn: () => priceListsApi.retrieve(id!),
    enabled: Boolean(id),
  });
}

export function useCreatePriceList() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: priceListsApi.create,
    onSuccess: () => {
      toast.success("Price list created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceLists.all() });
    },
    onError: (err) =>
      toast.error("Unable to create price list.", { description: getErrorMessage(err) }),
  });
}

export function usePriceListDetailActions(id: string) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const addPriceMutation = useMutation({
    mutationFn: (prices: Array<{ priceSetId: string; currencyCode: string; amount: number }>) =>
      priceListsApi.addPrices(id, prices),
    onSuccess: () => {
      toast.success("Price added successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceLists.detail(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceLists.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
    },
    onError: (err) => toast.error("Unable to add price.", { description: getErrorMessage(err) }),
  });

  const updateStatusMutation = useMutation({
    mutationFn: (status: PriceListStatus) => priceListsApi.updateStatus(id, status),
    onSuccess: () => {
      toast.success("Price list status updated successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceLists.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceLists.detail(id) });
    },
    onError: (err) =>
      toast.error("Unable to update price list status.", {
        description: getErrorMessage(err),
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => priceListsApi.delete(id),
    onSuccess: () => {
      toast.success("Price list deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceLists.all() });
    },
    onError: (err) =>
      toast.error("Unable to delete price list.", { description: getErrorMessage(err) }),
  });

  return { addPriceMutation, updateStatusMutation, deleteMutation };
}
