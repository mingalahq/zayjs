import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import {
  Badge,
  Button,
  Checkbox,
  DialogModal,
  Drawer,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  useToast,
} from "@zay/ui";
import { Check, Copy, KeyRound, Link2, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { formatDateTime } from "@/shared/lib/format";
import type { ApiKeyWithChannelsDTO } from "../api/settings.api";
import { useApiKeyMutations, useApiKeysList, useSalesChannelsList } from "../hooks/useSettings";
import { type ApiKeyFormValues, apiKeyFormSchema } from "../schemas/settings.schema";

const KEY_TYPE_OPTIONS = [
  { value: "publishable", label: "Publishable (pk_zay_*)" },
  { value: "secret", label: "Secret (sk_zay_*)" },
];

export function ApiKeysSettingsPage() {
  const { toast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [channelTarget, setChannelTarget] = useState<ApiKeyWithChannelsDTO | null>(null);
  const confirm = useConfirm();
  const [createdKey, setCreatedKey] = useState<{ title: string; token: string } | null>(null);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const keysQuery = useApiKeysList();
  const channelsQuery = useSalesChannelsList(true);
  const { createMutation, revokeMutation, syncChannelsMutation } = useApiKeyMutations();

  const channelNameById = new Map(
    (channelsQuery.data?.sales_channels ?? []).map((sc) => [sc.id, sc.name]),
  );

  const form = useForm<ApiKeyFormValues>({
    resolver: zodResolver(apiKeyFormSchema),
    defaultValues: { title: "", type: "publishable" },
  });

  useEffect(() => {
    if (drawerOpen) {
      form.reset({ title: "", type: "publishable" });
    }
  }, [drawerOpen, form]);

  function openChannelDrawer(key: ApiKeyWithChannelsDTO) {
    setChannelTarget(key);
    setSelectedChannelIds(key.salesChannelIds ?? []);
  }

  async function saveKeyChannels() {
    if (!channelTarget) {
      return;
    }

    const prev = new Set(channelTarget.salesChannelIds ?? []);
    const next = new Set(selectedChannelIds);
    const add = selectedChannelIds.filter((id) => !prev.has(id));
    const remove = Array.from(prev).filter((id) => !next.has(id));
    await syncChannelsMutation.mutateAsync({ id: channelTarget.id, add, remove });
    setChannelTarget(null);
  }

  async function onCreate(vals: ApiKeyFormValues) {
    try {
      const res = await createMutation.mutateAsync(vals);
      setDrawerOpen(false);

      if (res?.api_key?.token) {
        setCreatedKey({ title: res.api_key.title, token: res.api_key.token });
      }
    } catch {
      // Handled by mutation onError toast
    }
  }

  function copyToken(key: ApiKeyWithChannelsDTO) {
    void navigator.clipboard.writeText(key.token);
    setCopiedId(key.id);
    toast.info("API token copied to clipboard.");
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  const columns: DataTableColumn<ApiKeyWithChannelsDTO>[] = [
    {
      key: "title",
      header: "API Key",
      render: (k) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-slate-900">{k.title}</p>
            <p className="font-mono text-xs text-slate-500">{k.redacted}</p>
          </div>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (k) => (
        <Badge variant={k.type === "publishable" ? "accent" : "warning"}>{k.type}</Badge>
      ),
    },
    {
      key: "channels",
      header: "Sales Channels",
      render: (k) => {
        if (k.type !== "publishable") {
          return <span className="text-xs text-slate-400">All (Admin)</span>;
        }

        const ids = k.salesChannelIds ?? [];

        if (ids.length === 0) {
          return <span className="text-xs text-slate-400">Unscoped</span>;
        }

        return (
          <div className="flex flex-wrap gap-1">
            {ids.map((id) => (
              <Badge key={id} variant="neutral">
                {channelNameById.get(id) ?? id.slice(0, 8)}
              </Badge>
            ))}
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (k) => <StatusBadge status={k.revokedAt ? "canceled" : "active"} />,
    },
    {
      key: "createdAt",
      header: "Created",
      render: (k) => <span className="text-xs text-slate-500">{formatDateTime(k.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (k) => (
        <div className="flex items-center justify-end gap-1.5">
          {k.type === "publishable" && !k.revokedAt && (
            <PermissionGate permission="settings:manage">
              <Button size="sm" variant="secondary" onClick={() => openChannelDrawer(k)}>
                <Link2 className="h-3.5 w-3.5" />
                Manage Channels
              </Button>
            </PermissionGate>
          )}
          <PermissionGate permission="settings:manage">
            <Button size="sm" variant="secondary" onClick={() => copyToken(k)}>
              {copiedId === k.id ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Copy
            </Button>
          </PermissionGate>
          {!k.revokedAt && (
            <PermissionGate permission="settings:manage">
              <Button
                size="sm"
                variant="danger"
                disabled={revokeMutation.isPending}
                onClick={() => {
                  void confirm({
                    title: "Revoke API Key",
                    description: `Revoking "${k.title}" immediately invalidates all clients using this key. This cannot be undone.`,
                    confirmLabel: "Revoke Key",
                    onConfirm: async () => {
                      await revokeMutation.mutateAsync(k.id);
                    },
                  });
                }}
              >
                Revoke
              </Button>
            </PermissionGate>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="API Keys"
        description="Manage storefront and backend API keys."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => setDrawerOpen(true)}>
              <Plus className="h-4 w-4" />
              Create API Key
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={keysQuery.data?.api_keys ?? []}
        columns={columns}
        rowKey={(k) => k.id}
        loading={keysQuery.isLoading}
        error={keysQuery.error}
        onRetry={() => void keysQuery.refetch()}
        emptyTitle="No API keys yet"
        emptyDescription="Create an API key for storefront access."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create API Key"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="api-key-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Generating..." : "Generate Key"}
            </Button>
          </>
        }
      >
        <form
          id="api-key-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-4"
          noValidate
        >
          <Field label="Title" required error={form.formState.errors.title?.message}>
            <Input {...form.register("title")} placeholder="e.g. Web Storefront Production" />
          </Field>
          <Field label="Key Type">
            <Controller
              control={form.control}
              name="type"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => field.onChange(v)}
                  options={KEY_TYPE_OPTIONS}
                />
              )}
            />
          </Field>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(channelTarget)}
        onClose={() => setChannelTarget(null)}
        title={`Channels · ${channelTarget?.title ?? ""}`}
        description="Scope this publishable key to specific sales channels."
        footer={
          <>
            <Button variant="secondary" onClick={() => setChannelTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={syncChannelsMutation.isPending}
              onClick={() => void saveKeyChannels()}
            >
              {syncChannelsMutation.isPending ? "Saving..." : "Save Channels"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          {(channelsQuery.data?.sales_channels ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No sales channels configured yet.</p>
          ) : (
            (channelsQuery.data?.sales_channels ?? []).map((sc) => {
              const checked = selectedChannelIds.includes(sc.id);
              return (
                <div
                  key={sc.id}
                  className="rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/70"
                >
                  <Checkbox
                    label={sc.name}
                    description={sc.description ?? sc.id}
                    checked={checked}
                    onCheckedChange={(next) =>
                      setSelectedChannelIds(
                        next
                          ? [...selectedChannelIds, sc.id]
                          : selectedChannelIds.filter((id) => id !== sc.id),
                      )
                    }
                  />
                </div>
              );
            })
          )}
        </div>
      </Drawer>

      <DialogModal
        open={Boolean(createdKey)}
        onClose={() => setCreatedKey(null)}
        ariaLabel="API key created"
        className="max-w-lg"
      >
        <div className="border-b border-slate-100 px-6 py-5">
          <h3 className="text-base font-semibold text-[var(--zay-fg,#0f172a)]">API Key Created</h3>
          <p className="mt-0.5 text-xs text-[var(--zay-fg-muted,#64748b)]">
            Copy the token for &ldquo;{createdKey?.title}&rdquo; now and store it securely.
          </p>
        </div>

        <div className="px-6 py-5">
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-slate-900">
              {createdKey?.token}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (!createdKey) {
                  return;
                }

                void navigator.clipboard.writeText(createdKey.token);
                toast.info("API token copied to clipboard.");
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50/70 px-6 py-4">
          <Button onClick={() => setCreatedKey(null)}>Done</Button>
        </div>
      </DialogModal>
    </div>
  );
}
