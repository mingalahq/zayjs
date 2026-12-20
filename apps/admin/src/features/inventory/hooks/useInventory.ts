import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { inventoryApi } from "../api/inventory.api";

export function useInventoryItems(
  params?: Parameters<typeof inventoryApi.listItems>[0],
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
  const invalidateItems = [queryKeys.inventory.items()];

  const createItemMutation = useAppMutation({
    mutationFn: inventoryApi.createItem,
    invalidateKeys: invalidateItems,
    successMessage: "Inventory item created successfully.",
    errorMessage: "Unable to create inventory item.",
  });

  const upsertLevelMutation = useAppMutation({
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
    invalidateKeys: invalidateItems,
    successMessage: "Stock level updated successfully.",
    errorMessage: "Unable to update stock level.",
  });

  const adjustMutation = useAppMutation({
    mutationFn: (vars: { itemId: string; locationId: string; delta: number }) =>
      inventoryApi.adjustLevel(vars.itemId, vars.locationId, vars.delta),
    invalidateKeys: invalidateItems,
    errorMessage: "Unable to adjust stock level.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: inventoryApi.deleteItem,
    invalidateKeys: invalidateItems,
    successMessage: "Inventory item deleted successfully.",
    errorMessage: "Unable to delete inventory item.",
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
  const invalidateAll = [queryKeys.inventory.all()];

  const createMutation = useAppMutation({
    mutationFn: inventoryApi.createReservation,
    invalidateKeys: invalidateAll,
    successMessage: "Reservation created successfully.",
    errorMessage: "Unable to create reservation.",
  });

  const releaseMutation = useAppMutation({
    mutationFn: inventoryApi.releaseReservation,
    invalidateKeys: invalidateAll,
    successMessage: "Reservation released successfully.",
    errorMessage: "Unable to release reservation.",
  });

  return { createMutation, releaseMutation };
}
