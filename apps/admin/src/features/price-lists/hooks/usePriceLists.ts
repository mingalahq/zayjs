import { useQuery } from "@tanstack/react-query";
import type { PriceListStatus } from "@zay/types";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { priceListsApi } from "../api/price-lists.api";

export function usePriceLists(params: Parameters<typeof priceListsApi.list>[0] = {}) {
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
  return useAppMutation({
    mutationFn: priceListsApi.create,
    invalidateKeys: [queryKeys.priceLists.all()],
    successMessage: "Price list created successfully.",
    errorMessage: "Unable to create price list.",
  });
}

export function usePriceListDetailActions(id: string) {
  const addPriceMutation = useAppMutation({
    mutationFn: (prices: Array<{ priceSetId: string; currencyCode: string; amount: number }>) =>
      priceListsApi.addPrices(id, prices),
    invalidateKeys: [
      queryKeys.priceLists.detail(id),
      queryKeys.priceLists.all(),
      queryKeys.products.all(),
      queryKeys.auditLogs.all(),
    ],
    successMessage: "Price added successfully.",
    errorMessage: "Unable to add price.",
  });

  const updateStatusMutation = useAppMutation({
    mutationFn: (status: PriceListStatus) => priceListsApi.updateStatus(id, status),
    invalidateKeys: [
      queryKeys.priceLists.all(),
      queryKeys.priceLists.detail(id),
      queryKeys.auditLogs.all(),
    ],
    successMessage: "Price list status updated successfully.",
    errorMessage: "Unable to update price list status.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: () => priceListsApi.delete(id),
    invalidateKeys: [queryKeys.priceLists.all(), queryKeys.auditLogs.all()],
    successMessage: "Price list deleted successfully.",
    errorMessage: "Unable to delete price list.",
  });

  return { addPriceMutation, updateStatusMutation, deleteMutation };
}
