import { useQuery } from "@tanstack/react-query";
import type { OutboxStatus } from "@zay/types";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { settingsApi } from "../api/settings.api";

type ListParams = { q?: string; sort?: string; direction?: "asc" | "desc" };

export function useWebhooksList(params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.webhooks(), params],
    queryFn: () => settingsApi.listWebhooks(params),
  });
}

export function useWebhookMutations() {
  const invalidateKeys = [queryKeys.settings.webhooks()];

  const createMutation = useAppMutation({
    mutationFn: settingsApi.createWebhook,
    invalidateKeys,
    successMessage: "Webhook created successfully.",
    errorMessage: "Unable to create webhook.",
  });

  const toggleMutation = useAppMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      settingsApi.updateWebhook(vars.id, { isActive: vars.isActive }),
    invalidateKeys,
    successMessage: (_, vars) =>
      vars.isActive ? "Webhook enabled successfully." : "Webhook paused successfully.",
    errorMessage: "Unable to update webhook.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: settingsApi.deleteWebhook,
    invalidateKeys,
    successMessage: "Webhook deleted successfully.",
    errorMessage: "Unable to delete webhook.",
  });

  return { createMutation, toggleMutation, deleteMutation };
}

export function useOutboxEvents(
  params: ListParams & { limit?: number; offset?: number; status?: OutboxStatus } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.settings.outbox(), params],
    queryFn: () => settingsApi.listOutbox(params),
  });
}

export function useFlushOutbox() {
  return useAppMutation({
    mutationFn: settingsApi.flushOutbox,
    invalidateKeys: [queryKeys.settings.outbox()],
    successMessage: (res) => `Outbox flushed: ${res.delivered} delivered, ${res.failed} failed.`,
    errorMessage: "Unable to flush outbox.",
  });
}

export function useWorkflowExecutions(
  params: Parameters<typeof settingsApi.listWorkflowExecutions>[0] = {},
) {
  return useQuery({
    queryKey: queryKeys.settings.workflows(params),
    queryFn: () => settingsApi.listWorkflowExecutions(params),
  });
}

export function useKernelMeta(params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.kernel.meta(), params],
    queryFn: () => settingsApi.getKernelMetaWithQuery(params),
  });
}
