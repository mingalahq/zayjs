import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OutboxStatus } from "@zay/types";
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

export function useRegionsList(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.settings.regions(),
    queryFn: settingsApi.listRegions,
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

export function useSalesChannelsList(enabled = true) {
  return useQuery({
    queryKey: queryKeys.settings.salesChannels(),
    queryFn: settingsApi.listSalesChannels,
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

export function useStockLocationsList() {
  return useQuery({
    queryKey: queryKeys.settings.stockLocations(),
    queryFn: settingsApi.listLocations,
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

export function useRbacRoles() {
  return useQuery({
    queryKey: queryKeys.settings.roles(),
    queryFn: settingsApi.listRoles,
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

export function useApiKeysList() {
  return useQuery({
    queryKey: queryKeys.settings.apiKeys(),
    queryFn: settingsApi.listApiKeys,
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

export function useWebhooksList() {
  return useQuery({
    queryKey: queryKeys.settings.webhooks(),
    queryFn: settingsApi.listWebhooks,
  });
}

export function useWebhookMutations() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createMutation = useMutation({
    mutationFn: settingsApi.createWebhook,
    onSuccess: () => {
      toast.success("Webhook created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.webhooks() });
    },
    onError: (err) =>
      toast.error("Unable to create webhook.", { description: getErrorMessage(err) }),
  });

  const toggleMutation = useMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      settingsApi.updateWebhook(vars.id, { isActive: vars.isActive }),
    onSuccess: (_, vars) => {
      toast.success(
        vars.isActive ? "Webhook enabled successfully." : "Webhook paused successfully.",
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.webhooks() });
    },
    onError: (err) =>
      toast.error("Unable to update webhook.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: settingsApi.deleteWebhook,
    onSuccess: () => {
      toast.success("Webhook deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.webhooks() });
    },
    onError: (err) =>
      toast.error("Unable to delete webhook.", { description: getErrorMessage(err) }),
  });

  return { createMutation, toggleMutation, deleteMutation };
}

export function useOutboxEvents(
  params: { limit?: number; offset?: number; status?: OutboxStatus } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.settings.outbox(), params],
    queryFn: () => settingsApi.listOutbox(params),
  });
}

export function useFlushOutbox() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: settingsApi.flushOutbox,
    onSuccess: (res) => {
      toast.success(`Outbox flushed: ${res.delivered} delivered, ${res.failed} failed.`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.outbox() });
    },
    onError: (err) => toast.error("Unable to flush outbox.", { description: getErrorMessage(err) }),
  });
}

export function useWorkflowExecutions(params: { limit?: number; offset?: number } = {}) {
  return useQuery({
    queryKey: queryKeys.settings.workflows(params),
    queryFn: () => settingsApi.listWorkflowExecutions(params),
  });
}

export function useKernelMeta() {
  return useQuery({
    queryKey: queryKeys.kernel.meta(),
    queryFn: settingsApi.getKernelMeta,
  });
}
