import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { settingsApi } from "../api/settings.api";

export function useRbacRoles(
  params: { q?: string; sort?: string; direction?: "asc" | "desc" } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.settings.roles(), params],
    queryFn: () => settingsApi.listRoles(params),
  });
}

export function useRbacPermissions(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.settings.permissions(),
    queryFn: settingsApi.listPermissions,
    enabled,
  });
}

export function useRbacRoleMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const saveMutation = useMutation({
    mutationFn: (vars: {
      id?: string;
      name: string;
      description: string;
      permissions: string[];
    }) => {
      const { id, ...payload } = vars;
      return id ? settingsApi.updateRole(id, payload) : settingsApi.createRole(payload);
    },
    onSuccess: (_, vars) => {
      toast.success(vars.id ? "Role updated successfully." : "Role created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.roles() });
    },
    onError: (err) => toast.error("Unable to save role.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: settingsApi.deleteRole,
    onSuccess: () => {
      toast.success("Role deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.roles() });
    },
    onError: (err) => toast.error("Unable to delete role.", { description: getErrorMessage(err) }),
  });

  return { saveMutation, deleteMutation };
}

export function useApiKeysList(
  params: { q?: string; sort?: string; direction?: "asc" | "desc" } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.settings.apiKeys(), params],
    queryFn: () => settingsApi.listApiKeys(params),
  });
}

export function useApiKeyMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createMutation = useMutation({
    mutationFn: settingsApi.createApiKey,
    onSuccess: () => {
      toast.success("API key created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.apiKeys() });
    },
    onError: (err) =>
      toast.error("Unable to create API key.", { description: getErrorMessage(err) }),
  });

  const revokeMutation = useMutation({
    mutationFn: settingsApi.revokeApiKey,
    onSuccess: () => {
      toast.success("API key revoked successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.apiKeys() });
    },
    onError: (err) =>
      toast.error("Unable to revoke API key.", { description: getErrorMessage(err) }),
  });

  const syncChannelsMutation = useMutation({
    mutationFn: (vars: { id: string; add: string[]; remove: string[] }) =>
      settingsApi.syncApiKeyChannels(vars.id, { add: vars.add, remove: vars.remove }),
    onSuccess: () => {
      toast.success("API key channels updated successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.apiKeys() });
    },
    onError: (err) =>
      toast.error("Unable to update API key channels.", {
        description: getErrorMessage(err),
      }),
  });

  return { createMutation, revokeMutation, syncChannelsMutation };
}
