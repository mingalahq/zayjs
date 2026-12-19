import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OutboxStatus } from "@zay/types";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { settingsApi } from "../api/settings.api";

type ListParams = { q?: string; sort?: string; direction?: "asc" | "desc" };

export function useWebhooksList(params: ListParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.settings.webhooks(), params],
    queryFn: () => settingsApi.listWebhooks(params),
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
  params: ListParams & { limit?: number; offset?: number; status?: OutboxStatus } = {},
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
