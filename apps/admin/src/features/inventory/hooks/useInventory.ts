import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { inventoryApi } from "../api/inventory.api";

export function useInventoryItems(
  params?: {
    q?: string;
    limit?: number;
    offset?: number;
    sort?: string;
    direction?: "asc" | "desc";
  },
  enabled = true,
) {
  return useQuery({
    queryKey: params ? [...queryKeys.inventory.items(), params] : queryKeys.inventory.items(),
    queryFn: () => inventoryApi.listItems(params),
    enabled,
  });
}

export function useInventoryLocations() {
  return useQuery({
    queryKey: queryKeys.settings.stockLocations(),
    queryFn: inventoryApi.listLocations,
  });
}

export function useInventoryMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createItemMutation = useMutation({
    mutationFn: inventoryApi.createItem,
    onSuccess: () => {
      toast.success("Inventory item created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.items() });
    },
    onError: (err) =>
      toast.error("Unable to create inventory item.", { description: getErrorMessage(err) }),
  });

  const upsertLevelMutation = useMutation({
    mutationFn: (vars: {
      itemId: string;
      locationId: string;
      stockedQuantity: number;
      incomingQuantity: number;
    }) =>
      inventoryApi.upsertLevel(vars.itemId, {
        locationId: vars.locationId,
        stockedQuantity: vars.stockedQuantity,
        incomingQuantity: vars.incomingQuantity,
      }),
    onSuccess: () => {
      toast.success("Stock level updated successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.items() });
    },
    onError: (err) =>
      toast.error("Unable to update stock level.", { description: getErrorMessage(err) }),
  });

  const adjustMutation = useMutation({
    mutationFn: (vars: { itemId: string; locationId: string; delta: number }) =>
      inventoryApi.adjustLevel(vars.itemId, vars.locationId, vars.delta),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.items() });
    },
    onError: (err) =>
      toast.error("Unable to adjust stock level.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: inventoryApi.deleteItem,
    onSuccess: () => {
      toast.success("Inventory item deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.items() });
    },
    onError: (err) =>
      toast.error("Unable to delete inventory item.", { description: getErrorMessage(err) }),
  });

  return {
    createItemMutation,
    upsertLevelMutation,
    adjustMutation,
    deleteMutation,
  };
}

export function useReservationsList(
  params: { q?: string; sort?: string; direction?: "asc" | "desc" } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.inventory.reservations(), params],
    queryFn: () => inventoryApi.listReservations(params),
  });
}

export function useReservationMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createMutation = useMutation({
    mutationFn: inventoryApi.createReservation,
    onSuccess: () => {
      toast.success("Reservation created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
    },
    onError: (err) =>
      toast.error("Unable to create reservation.", { description: getErrorMessage(err) }),
  });

  const releaseMutation = useMutation({
    mutationFn: inventoryApi.releaseReservation,
    onSuccess: () => {
      toast.success("Reservation released successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
    },
    onError: (err) =>
      toast.error("Unable to release reservation.", { description: getErrorMessage(err) }),
  });

  return { createMutation, releaseMutation };
}
