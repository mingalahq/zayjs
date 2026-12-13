import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { OutboxEventDTO, WebhookEndpointDTO, WorkflowExecutionDTO } from "@zay/types";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  DialogModal,
  Drawer,
  Field,
  Input,
  PageHeader,
  StatusBadge,
  useToast,
} from "@zay/ui";
import {
  Activity,
  Check,
  Copy,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { formatDateTime } from "@/shared/lib/format";
import type { PublicWebhookDTO } from "../api/settings.api";
import {
  useFlushOutbox,
  useOutboxEvents,
  useWebhookMutations,
  useWebhooksList,
  useWorkflowExecutions,
} from "../hooks/useSettings";
import { type CreateWebhookFormValues, createWebhookFormSchema } from "../schemas/settings.schema";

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

export function WebhooksSettingsPage() {
  const { toast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [createdSecret, setCreatedSecret] = useState<WebhookEndpointDTO | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [outboxOffset, setOutboxOffset] = useState(0);
  const [outboxStatus, setOutboxStatus] = useState<string>("");
  const outboxLimit = 20;

  const webhooksQuery = useWebhooksList();
  const outboxQuery = useOutboxEvents({
    limit: outboxLimit,
    offset: outboxOffset,
    status: (outboxStatus || undefined) as "pending" | "delivered" | "failed" | undefined,
  });
  const { createMutation, toggleMutation, deleteMutation } = useWebhookMutations();
  const flushMutation = useFlushOutbox();

  const form = useForm<CreateWebhookFormValues>({
    resolver: zodResolver(createWebhookFormSchema),
    defaultValues: { url: "", description: "", events: ["order.*"] },
  });

  useEffect(() => {
    if (drawerOpen) {
      form.reset({ url: "", description: "", events: ["order.*"] });
    }
  }, [drawerOpen, form]);

  const selectedEvents = form.watch("events");

  async function onCreate(values: CreateWebhookFormValues) {
    const res = await createMutation.mutateAsync({
      url: values.url,
      description: values.description || null,
      events: values.events,
      isActive: true,
    });
    setDrawerOpen(false);
    setCreatedSecret(res.webhook);
    setCopiedSecret(false);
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
      key: "status",
      header: "Status",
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
              onClick={() => deleteMutation.mutate(w.id)}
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
      key: "event",
      header: "Event",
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
      align: "right",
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
            <Button onClick={() => setDrawerOpen(true)}>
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
          filters={[
            { value: "", label: "All" },
            { value: "pending", label: "Pending" },
            { value: "delivered", label: "Delivered" },
            { value: "failed", label: "Failed" },
          ]}
          activeFilter={outboxStatus}
          onFilterChange={(val) => {
            setOutboxStatus(val);
            setOutboxOffset(0);
          }}
          count={outboxQuery.data?.count ?? 0}
          limit={outboxLimit}
          offset={outboxOffset}
          onPageChange={setOutboxOffset}
          emptyTitle="Outbox is empty"
          emptyDescription="Domain events appear here as records change."
        />
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add Webhook Endpoint"
        description="Payloads are signed with HMAC-SHA256 in the X-Zay-Signature header."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="webhook-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create Webhook"}
            </Button>
          </>
        }
      >
        <form
          id="webhook-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-5"
          noValidate
        >
          <Field label="Endpoint URL" required error={form.formState.errors.url?.message}>
            <Input {...form.register("url")} placeholder="https://api.example.com/webhooks/zay" />
          </Field>

          <Field label="Description" error={form.formState.errors.description?.message}>
            <Input {...form.register("description")} placeholder="e.g. ERP fulfillment sync" />
          </Field>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">Subscribed Events</p>
            {form.formState.errors.events && (
              <p className="text-xs text-rose-600">{form.formState.errors.events.message}</p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {WEBHOOK_EVENT_PRESETS.map((ev) => {
                const checked = selectedEvents.includes(ev);
                return (
                  <div
                    key={ev}
                    className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70"
                  >
                    <Checkbox
                      label={ev}
                      checked={checked}
                      onCheckedChange={(next) => {
                        const updated = next
                          ? [...selectedEvents, ev]
                          : selectedEvents.filter((item) => item !== ev);
                        form.setValue("events", updated, { shouldValidate: true });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </form>
      </Drawer>

      <DialogModal
        open={Boolean(createdSecret)}
        onClose={() => setCreatedSecret(null)}
        ariaLabel="Save Webhook Signing Secret"
      >
        <div className="border-b border-slate-100 px-6 py-5">
          <h3 className="text-base font-semibold text-slate-900">Save Webhook Signing Secret</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            This secret is shown only once. Store it securely to verify X-Zay-Signature headers.
          </p>
        </div>
        {createdSecret && (
          <div className="space-y-3 px-6 py-5">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-4 py-3 text-xs text-white">
              <code className="truncate font-mono">{createdSecret.secret}</code>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => copySigningSecret(createdSecret.secret)}
              >
                {copiedSecret ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              Endpoint: <span className="font-mono">{createdSecret.url}</span>
            </p>
          </div>
        )}
        <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50/70 px-6 py-4">
          <Button onClick={() => setCreatedSecret(null)}>Done</Button>
        </div>
      </DialogModal>
    </div>
  );
}

function getWorkflowStatusVariant(status: string): "success" | "warning" | "danger" {
  if (status === "completed") {
    return "success";
  }

  if (status === "compensated") {
    return "warning";
  }

  return "danger";
}

export function WorkflowExecutionsPage() {
  const [selected, setSelected] = useState<WorkflowExecutionDTO | null>(null);
  const query = useWorkflowExecutions(50);

  const columns: DataTableColumn<WorkflowExecutionDTO>[] = [
    {
      key: "workflow",
      header: "Workflow",
      render: (w) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Activity className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-slate-900">{w.workflowName}</p>
            <p className="font-mono text-xs text-slate-400">{w.id}</p>
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (w) => {
        let badgeStatus: "completed" | "pending" | "canceled" | "active" = "active";
        if (w.status === "completed") {
          badgeStatus = "completed";
        } else if (w.status === "compensated") {
          badgeStatus = "pending";
        } else if (w.status === "failed") {
          badgeStatus = "canceled";
        }

        return <StatusBadge status={badgeStatus} />;
      },
    },
    {
      key: "steps",
      header: "Steps",
      render: (w) => (
        <div className="flex flex-wrap gap-1">
          {w.executedSteps.length === 0 ? (
            <span className="text-xs text-slate-400">—</span>
          ) : (
            w.executedSteps.map((step) => (
              <Badge key={step} variant="neutral">
                {step}
              </Badge>
            ))
          )}
        </div>
      ),
    },
    {
      key: "duration",
      header: "Duration",
      render: (w) => (
        <span className="font-mono text-xs text-slate-600">
          {w.durationMs !== null ? `${w.durationMs}ms` : "—"}
        </span>
      ),
    },
    {
      key: "createdAt",
      header: "Started",
      align: "right",
      render: (w) => <span className="text-xs text-slate-500">{formatDateTime(w.createdAt)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflow Executions"
        description="Inspect Saga workflow runs, executed steps, and rollback compensations."
        actions={
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        }
      />

      <DataTable
        rows={query.data?.executions ?? []}
        columns={columns}
        rowKey={(w) => w.id}
        onRowClick={(w) => setSelected(w)}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle="No workflow executions yet"
        emptyDescription="Recent checkouts, shipments, and refunds appear here."
      />

      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.workflowName ?? "Execution"}
        description={selected?.id}
      >
        {selected && (
          <div className="space-y-5 text-xs">
            <Card className="space-y-2 p-4">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status</span>
                <Badge variant={getWorkflowStatusVariant(selected.status)}>{selected.status}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Duration</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selected.durationMs !== null ? `${selected.durationMs}ms` : "Running"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Started</span>
                <span className="text-slate-700">{formatDateTime(selected.createdAt)}</span>
              </div>
              {selected.finishedAt && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Finished</span>
                  <span className="text-slate-700">{formatDateTime(selected.finishedAt)}</span>
                </div>
              )}
            </Card>

            {selected.errorMessage && (
              <div className="rounded-xl bg-rose-50 p-3.5 text-rose-800">
                <p className="font-semibold">Error</p>
                <p className="mt-1 font-mono">{selected.errorMessage}</p>
              </div>
            )}

            <div className="space-y-2">
              <p className="font-semibold text-slate-900">
                Executed Steps ({selected.executedSteps.length})
              </p>
              <ol className="space-y-1.5">
                {selected.executedSteps.map((step, idx) => (
                  <li
                    key={step}
                    className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 font-mono text-slate-700"
                  >
                    <span className="text-slate-400">{idx + 1}.</span>
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            {selected.compensations.length > 0 && (
              <div className="space-y-2">
                <p className="font-semibold text-slate-900">
                  LIFO Compensations ({selected.compensations.length})
                </p>
                <ul className="space-y-1.5">
                  {selected.compensations.map((comp) => (
                    <li
                      key={`${comp.stepName}-${comp.status}`}
                      className="flex items-center justify-between rounded-lg bg-amber-50/70 px-3 py-2"
                    >
                      <span className="font-mono text-slate-800">{comp.stepName}</span>
                      <Badge variant={comp.status === "compensated" ? "warning" : "danger"}>
                        {comp.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
