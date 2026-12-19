import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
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
  const { toast } = useToast();

  return useMutation({
    mutationFn: settingsApi.updateStore,
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.settings.store(), data);
      toast.success("Store settings updated successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.store() });
    },
    onError: (err) =>
      toast.error("Unable to update store settings.", {
        description: getErrorMessage(err),
      }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const saveMutation = useMutation({
    mutationFn: (vars: { id?: string; payload: Parameters<typeof settingsApi.createRegion>[0] }) =>
      vars.id
        ? settingsApi.updateRegion(vars.id, vars.payload)
        : settingsApi.createRegion(vars.payload),
    onSuccess: (_, vars) => {
      toast.success(vars.id ? "Region updated successfully." : "Region created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.regions() });
    },
    onError: (err) => toast.error("Unable to save region.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: settingsApi.deleteRegion,
    onSuccess: () => {
      toast.success("Region deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.regions() });
    },
    onError: (err) =>
      toast.error("Unable to delete region.", { description: getErrorMessage(err) }),
  });

  return { saveMutation, deleteMutation };
}
