import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { settingsApi } from "../api/settings.api";

type ListParams = { q?: string; sort?: string; direction?: "asc" | "desc" };

export function useSalesChannelsList(enabled = true, params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.salesChannels(), params],
    queryFn: () => settingsApi.listSalesChannelsWithQuery(params),
    enabled,
  });
}

export function useSalesChannelMutations() {
  const createMutation = useAppMutation({
    mutationFn: settingsApi.createSalesChannel,
    invalidateKeys: [queryKeys.settings.salesChannels()],
    successMessage: "Sales channel created successfully.",
    errorMessage: "Unable to create sales channel.",
  });

  const linkProductMutation = useAppMutation({
    mutationFn: (vars: { channelId: string; productId: string }) =>
      settingsApi.linkProductToChannel(vars.channelId, vars.productId),
    invalidateKeys: [queryKeys.products.all()],
    successMessage: "Product linked to sales channel successfully.",
    errorMessage: "Unable to link product to sales channel.",
  });

  const unlinkProductMutation = useAppMutation({
    mutationFn: (vars: { channelId: string; productId: string }) =>
      settingsApi.unlinkProductFromChannel(vars.channelId, vars.productId),
    invalidateKeys: [queryKeys.products.all()],
    successMessage: "Product unlinked from sales channel successfully.",
    errorMessage: "Unable to unlink product from sales channel.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: settingsApi.deleteSalesChannel,
    invalidateKeys: [queryKeys.settings.salesChannels()],
    successMessage: "Sales channel deleted successfully.",
    errorMessage: "Unable to delete sales channel.",
  });

  return { createMutation, linkProductMutation, unlinkProductMutation, deleteMutation };
}

export function useStockLocationsList(params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.stockLocations(), params],
    queryFn: () => settingsApi.listLocations(params),
  });
}

export function useStockLocationMutations() {
  const invalidateKeys = [queryKeys.settings.stockLocations()];

  const createMutation = useAppMutation({
    mutationFn: settingsApi.createLocation,
    invalidateKeys,
    successMessage: "Stock location created successfully.",
    errorMessage: "Unable to create stock location.",
  });

  const linkChannelMutation = useAppMutation({
    mutationFn: (vars: { locationId: string; channelId: string }) =>
      settingsApi.linkChannelToLocation(vars.locationId, vars.channelId),
    invalidateKeys,
    successMessage: "Sales channel linked to stock location successfully.",
    errorMessage: "Unable to link sales channel.",
  });

  const unlinkChannelMutation = useAppMutation({
    mutationFn: (vars: { locationId: string; channelId: string }) =>
      settingsApi.unlinkChannelFromLocation(vars.locationId, vars.channelId),
    invalidateKeys,
    successMessage: "Sales channel unlinked from stock location.",
    errorMessage: "Unable to unlink sales channel.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: settingsApi.deleteLocation,
    invalidateKeys,
    successMessage: "Stock location deleted successfully.",
    errorMessage: "Unable to delete stock location.",
  });

  return { createMutation, linkChannelMutation, unlinkChannelMutation, deleteMutation };
}
