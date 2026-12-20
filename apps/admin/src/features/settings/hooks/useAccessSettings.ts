import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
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
  const invalidateKeys = [queryKeys.settings.roles(), queryKeys.auditLogs.all()];

  const saveMutation = useAppMutation({
    mutationFn: (vars: {
      id?: string;
      name: string;
      description: string;
      permissions: string[];
    }) => {
      const { id, ...payload } = vars;
      return id ? settingsApi.updateRole(id, payload) : settingsApi.createRole(payload);
    },
    invalidateKeys,
    successMessage: (_, vars) =>
      vars.id ? "Role updated successfully." : "Role created successfully.",
    errorMessage: "Unable to save role.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: settingsApi.deleteRole,
    invalidateKeys,
    successMessage: "Role deleted successfully.",
    errorMessage: "Unable to delete role.",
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
  const invalidateKeys = [queryKeys.settings.apiKeys(), queryKeys.auditLogs.all()];

  const createMutation = useAppMutation({
    mutationFn: settingsApi.createApiKey,
    invalidateKeys,
    successMessage: "API key created successfully.",
    errorMessage: "Unable to create API key.",
  });

  const revokeMutation = useAppMutation({
    mutationFn: settingsApi.revokeApiKey,
    invalidateKeys,
    successMessage: "API key revoked successfully.",
    errorMessage: "Unable to revoke API key.",
  });

  const syncChannelsMutation = useAppMutation({
    mutationFn: (vars: { id: string; add: string[]; remove: string[] }) =>
      settingsApi.syncApiKeyChannels(vars.id, { add: vars.add, remove: vars.remove }),
    invalidateKeys,
    successMessage: "API key channels updated successfully.",
    errorMessage: "Unable to update API key channels.",
  });

  return { createMutation, revokeMutation, syncChannelsMutation };
}
