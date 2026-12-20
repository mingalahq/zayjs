import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { settingsApi } from "../api/settings.api";

export function useStoreSettings(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.settings.store(),
    queryFn: settingsApi.getStore,
    enabled: options?.enabled ?? true,
  });
}

export function useUpdateStoreSettings() {
  const queryClient = useQueryClient();

  return useAppMutation({
    mutationFn: settingsApi.updateStore,
    invalidateKeys: [queryKeys.settings.store(), queryKeys.auditLogs.all()],
    successMessage: "Store settings updated successfully.",
    errorMessage: "Unable to update store settings.",
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.settings.store(), data);
    },
  });
}

export function useRegionsList(
  options?: { enabled?: boolean },
  params: { q?: string; sort?: string; direction?: "asc" | "desc" } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.settings.regions(), params],
    queryFn: () => settingsApi.listRegionsWithQuery(params),
    enabled: options?.enabled ?? true,
  });
}

export function useRegionMutations() {
  const invalidateKeys = [queryKeys.settings.regions()];

  const saveMutation = useAppMutation({
    mutationFn: (vars: { id?: string; payload: Parameters<typeof settingsApi.createRegion>[0] }) =>
      vars.id
        ? settingsApi.updateRegion(vars.id, vars.payload)
        : settingsApi.createRegion(vars.payload),
    invalidateKeys,
    successMessage: (_, vars) =>
      vars.id ? "Region updated successfully." : "Region created successfully.",
    errorMessage: "Unable to save region.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: settingsApi.deleteRegion,
    invalidateKeys,
    successMessage: "Region deleted successfully.",
    errorMessage: "Unable to delete region.",
  });

  return { saveMutation, deleteMutation };
}
