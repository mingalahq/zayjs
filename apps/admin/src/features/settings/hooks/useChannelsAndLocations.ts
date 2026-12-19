import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createMutation = useMutation({
    mutationFn: settingsApi.createSalesChannel,
    onSuccess: () => {
      toast.success("Sales channel created successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.salesChannels(),
      });
    },
    onError: (err) =>
      toast.error("Unable to create sales channel.", {
        description: getErrorMessage(err),
      }),
  });

  const linkProductMutation = useMutation({
    mutationFn: (vars: { channelId: string; productId: string }) =>
      settingsApi.linkProductToChannel(vars.channelId, vars.productId),
    onSuccess: () => {
      toast.success("Product linked to sales channel successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
    },
    onError: (err) =>
      toast.error("Unable to link product to sales channel.", {
        description: getErrorMessage(err),
      }),
  });

  const unlinkProductMutation = useMutation({
    mutationFn: (vars: { channelId: string; productId: string }) =>
      settingsApi.unlinkProductFromChannel(vars.channelId, vars.productId),
    onSuccess: () => {
      toast.success("Product unlinked from sales channel successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
    },
    onError: (err) =>
      toast.error("Unable to unlink product from sales channel.", {
        description: getErrorMessage(err),
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: settingsApi.deleteSalesChannel,
    onSuccess: () => {
      toast.success("Sales channel deleted successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.salesChannels(),
      });
    },
    onError: (err) =>
      toast.error("Unable to delete sales channel.", {
        description: getErrorMessage(err),
      }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createMutation = useMutation({
    mutationFn: settingsApi.createLocation,
    onSuccess: () => {
      toast.success("Stock location created successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.stockLocations(),
      });
    },
    onError: (err) =>
      toast.error("Unable to create stock location.", {
        description: getErrorMessage(err),
      }),
  });

  const linkChannelMutation = useMutation({
    mutationFn: (vars: { locationId: string; channelId: string }) =>
      settingsApi.linkChannelToLocation(vars.locationId, vars.channelId),
    onSuccess: () => {
      toast.success("Sales channel linked to stock location successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.stockLocations(),
      });
    },
    onError: (err) =>
      toast.error("Unable to link sales channel.", {
        description: getErrorMessage(err),
      }),
  });

  const unlinkChannelMutation = useMutation({
    mutationFn: (vars: { locationId: string; channelId: string }) =>
      settingsApi.unlinkChannelFromLocation(vars.locationId, vars.channelId),
    onSuccess: () => {
      toast.success("Sales channel unlinked from stock location.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.stockLocations(),
      });
    },
    onError: (err) =>
      toast.error("Unable to unlink sales channel.", {
        description: getErrorMessage(err),
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: settingsApi.deleteLocation,
    onSuccess: () => {
      toast.success("Stock location deleted successfully.");
      void queryClient.invalidateQueries({
        queryKey: queryKeys.settings.stockLocations(),
      });
    },
    onError: (err) =>
      toast.error("Unable to delete stock location.", {
        description: getErrorMessage(err),
      }),
  });

  return { createMutation, linkChannelMutation, unlinkChannelMutation, deleteMutation };
}
