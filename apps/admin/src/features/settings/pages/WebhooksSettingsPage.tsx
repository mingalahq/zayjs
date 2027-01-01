import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconPlayerPause as Pause,
  IconPlayerPlay as Play,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconSend as Send,
  IconTrash as Trash2,
  IconWebhook as Webhook,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { OutboxEventDTO, OutboxStatus, WebhookEndpointDTO } from "@zay/types";
import { Badge, Button, PageHeader, StatusBadge, useToast } from "@zay/ui";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";
import type { PublicWebhookDTO } from "../api/settings-api";
import { WebhookModals } from "../components/WebhookModals";
import {
  useFlushOutbox,
  useOutboxEvents,
  useWebhookMutations,
  useWebhooksList,
} from "../hooks/useSettings";
import { type CreateWebhookFormValues, createWebhookFormSchema } from "../schemas/settings-schema";

const WEBHOOK_EVENT_PRESETS = [
  "order.*",
  "order.placed",
  "order.canceled",
  "order.refunded",
  "payment.captured",
  "fulfillment.*",
  "product.*",
  "customer.*",
  "*",
] as const;

type WebhookOverlay = { type: "create" } | { type: "secret"; webhook: WebhookEndpointDTO };

function parseOutboxStatus(value: string): OutboxStatus | undefined {
  if (value === "pending" || value === "delivered" || value === "failed") {
    return value;
  }

  return undefined;
}

export function WebhooksSettingsPage() {
  const { toast } = useToast();
  const confirm = useConfirm();
  const overlay = useDisclosure<WebhookOverlay>();
  const webhookList = useListParams({ queryPrefix: "webhooks" });
  const outboxList = useListParams({ queryPrefix: "outbox" });
  const [copiedSecret, setCopiedSecret] = useState(false);

  const activeOverlay = overlay.data;
  const isCreateOpen = activeOverlay?.type === "create";
  const createdSecret = activeOverlay?.type === "secret" ? activeOverlay.webhook : null;
  const outboxStatus = outboxList.getFilter("status");
  const outboxLimit = 20;

  const webhooksQuery = useWebhooksList({
    q: webhookList.debouncedSearch || undefined,
    sort: webhookList.sortKey || undefined,
    direction: webhookList.sortDirection,
  });
  const outboxQuery = useOutboxEvents({
    limit: outboxLimit,
    offset: outboxList.offset,
    status: parseOutboxStatus(outboxStatus),
    q: outboxList.debouncedSearch || undefined,
    sort: outboxList.sortKey || undefined,
    direction: outboxList.sortDirection,
  });
  const { createMutation, toggleMutation, deleteMutation } = useWebhookMutations();
  const flushMutation = useFlushOutbox();

  const form = useForm<CreateWebhookFormValues>({
    resolver: zodResolver(createWebhookFormSchema),
    defaultValues: { url: "", description: "", events: ["order.*"] },
  });

  useEffect(() => {
    if (isCreateOpen) {
      form.reset({ url: "", description: "", events: ["order.*"] });
    }
  }, [isCreateOpen, form]);

  const selectedEvents = form.watch("events");

  async function onCreate(values: CreateWebhookFormValues) {
    const result = await createMutation.mutateAsync({
      url: values.url,
      description: values.description || null,
      events: values.events,
      isActive: true,
    });
    setCopiedSecret(false);
    overlay.open({ type: "secret", webhook: result.webhook });
  }

  function copySigningSecret(secret: string) {
    void navigator.clipboard.writeText(secret);
    setCopiedSecret(true);
    toast.info("Signing secret copied to clipboard.");
  }

  const webhookColumns: DataTableColumn<PublicWebhookDTO>[] = [
    {
      key: "url",
      header: "Endpoint",
      sortable: true,
      maxWidth: 220,
      text: (w) => (w.description ? `${w.url} - ${w.description}` : w.url),
      render: (w) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Webhook className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate font-mono text-xs font-medium text-slate-900">{w.url}</p>
            <p className="text-xs text-slate-500">{w.description || w.redactedSecret}</p>
          </div>
        </div>
      ),
    },
    {
      key: "events",
      header: "Events",
      render: (w) => (
        <div className="flex flex-wrap gap-1">
          {w.events.map((ev) => (
            <Badge key={ev} variant="accent">
              {ev}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      sortable: true,
      render: (w) => <StatusBadge status={w.isActive ? "active" : "canceled"} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (w) => (
        <PermissionGate permission="settings:manage">
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={toggleMutation.isPending}
              onClick={() => toggleMutation.mutate({ id: w.id, isActive: !w.isActive })}
            >
              {w.isActive ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Enable
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => {
                void confirm({
                  title: "Delete Webhook Endpoint",
                  description: `Deleting "${w.url}" immediately stops all event deliveries to this endpoint. This cannot be undone.`,
                  confirmLabel: "Delete Webhook",
                  onConfirm: async () => {
                    await deleteMutation.mutateAsync(w.id);
                  },
                });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  const outboxColumns: DataTableColumn<OutboxEventDTO>[] = [
    {
      key: "eventName",
      header: "Event",
      sortable: true,
      maxWidth: 220,
      text: (e) => `${e.eventName} - ${e.id}`,
      render: (e) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900">{e.eventName}</p>
          <p className="font-mono text-[11px] text-slate-400">{e.id}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Delivery",
      sortable: true,
      render: (e) => {
        let badgeStatus: "completed" | "canceled" | "pending" = "pending";
        if (e.status === "delivered") {
          badgeStatus = "completed";
        } else if (e.status === "failed") {
          badgeStatus = "canceled";
        }

        return <StatusBadge status={badgeStatus} />;
      },
    },
    {
      key: "attempts",
      header: "Attempts",
      sortable: true,
      render: (e) => (
        <span className="text-xs text-slate-600">
          {e.attempts}
          {e.lastError ? ` · ${e.lastError.slice(0, 60)}` : ""}
        </span>
      ),
    },
    {
      key: "createdAt",
      header: "Queued",
      sortable: true,
      align: "right",
      nowrap: true,
      render: (e) => <span className="text-xs text-slate-500">{formatDateTime(e.createdAt)}</span>,
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="Webhooks & Outbox"
        description="Deliver HMAC-SHA256 signed domain events to external services."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => overlay.open({ type: "create" })}>
              <Plus className="h-4 w-4" />
              Add Webhook
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={webhooksQuery.data?.webhooks ?? []}
        columns={webhookColumns}
        rowKey={(w) => w.id}
        loading={webhooksQuery.isLoading}
        error={webhooksQuery.error}
        onRetry={() => void webhooksQuery.refetch()}
        count={webhooksQuery.data?.count ?? 0}
        searchValue={webhookList.search}
        onSearchChange={webhookList.setSearch}
        searchableName="webhook endpoint"
        sortKey={webhookList.sortKey}
        sortDirection={webhookList.sortDirection}
        onSortChange={(sort) => webhookList.setSort(sort.key, sort.direction)}
        emptyTitle="No webhooks registered"
        emptyDescription="Add an endpoint to receive signed events."
      />

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Event Outbox</h2>
            <p className="text-xs text-slate-500">
              Recent domain events queued for reliable webhook delivery.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => void outboxQuery.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <PermissionGate permission="settings:manage">
              <Button
                size="sm"
                disabled={flushMutation.isPending}
                onClick={() => flushMutation.mutate()}
              >
                <Send className="h-3.5 w-3.5" />
                {flushMutation.isPending ? "Flushing..." : "Flush Pending"}
              </Button>
            </PermissionGate>
          </div>
        </div>

        <DataTable
          rows={outboxQuery.data?.events ?? []}
          columns={outboxColumns}
          rowKey={(e) => e.id}
          loading={outboxQuery.isLoading}
          error={outboxQuery.error}
          onRetry={() => void outboxQuery.refetch()}
          count={outboxQuery.data?.count ?? 0}
          limit={outboxLimit}
          offset={outboxList.offset}
          onPageChange={outboxList.setOffset}
          searchValue={outboxList.search}
          onSearchChange={outboxList.setSearch}
          searchableName="outbox event"
          sortKey={outboxList.sortKey}
          sortDirection={outboxList.sortDirection}
          onSortChange={(sort) => outboxList.setSort(sort.key, sort.direction)}
          filters={[
            { value: "", label: "All" },
            { value: "pending", label: "Pending" },
            { value: "delivered", label: "Delivered" },
            { value: "failed", label: "Failed" },
          ]}
          activeFilter={outboxStatus}
          onFilterChange={(val) => outboxList.setFilter("status", val)}
          emptyTitle="Outbox is empty"
          emptyDescription="Domain events appear here as records change."
        />
      </div>

      <WebhookModals
        isCreateOpen={isCreateOpen}
        createdSecret={createdSecret}
        copiedSecret={copiedSecret}
        eventPresets={WEBHOOK_EVENT_PRESETS}
        selectedEvents={selectedEvents}
        form={form}
        isCreating={createMutation.isPending}
        onClose={overlay.close}
        onCreate={onCreate}
        onCopySecret={copySigningSecret}
      />
    </div>
  );
}
