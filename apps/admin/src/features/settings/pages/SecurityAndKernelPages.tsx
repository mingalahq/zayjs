import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { RoleDefinition } from "@zay/types";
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
  Select,
  Skeleton,
  StatusBadge,
  useToast,
} from "@zay/ui";
import { Blocks, Check, Copy, KeyRound, Link2, Plus, Shield, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { QueryErrorCard } from "@/shared/components/QueryState";
import { formatDateTime } from "@/shared/lib/format";
import type { ApiKeyWithChannelsDTO } from "../api/settings.api";
import {
  useApiKeyMutations,
  useApiKeysList,
  useKernelMeta,
  useRbacPermissions,
  useRbacRoleMutations,
  useRbacRoles,
  useSalesChannelsList,
} from "../hooks/useSettings";
import {
  type ApiKeyFormValues,
  apiKeyFormSchema,
  type RoleFormValues,
  roleFormSchema,
} from "../schemas/settings.schema";

const KEY_TYPE_OPTIONS = [
  { value: "publishable", label: "Publishable (pk_zay_*)" },
  { value: "secret", label: "Secret (sk_zay_*)" },
];

export function RolesSettingsPage() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<RoleDefinition | null>(null);

  const rolesQuery = useRbacRoles();
  const permsQuery = useRbacPermissions(drawerOpen);
  const { saveMutation, deleteMutation } = useRbacRoleMutations();

  const form = useForm<RoleFormValues>({
    resolver: zodResolver(roleFormSchema),
    defaultValues: {
      name: "",
      description: "",
      permissions: ["orders:read", "products:read"],
    },
  });

  useEffect(() => {
    if (!drawerOpen) return;
    form.reset({
      name: editing?.name ?? "",
      description: editing?.description ?? "",
      permissions: editing ? [...editing.permissions] : ["orders:read", "products:read"],
    });
  }, [drawerOpen, editing, form]);

  async function onSubmit(vals: RoleFormValues) {
    await saveMutation.mutateAsync({ id: editing?.id, ...vals });
    setDrawerOpen(false);
    setEditing(null);
  }

  const selectedPerms = form.watch("permissions");
  const allPerms = permsQuery.data?.permissions ?? [];

  const columns: DataTableColumn<RoleDefinition>[] = [
    {
      key: "name",
      header: "Role",
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <Shield className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <p className="font-medium text-slate-900">{r.name}</p>
              {r.isSystem && <Badge variant="neutral">System</Badge>}
            </div>
            <p className="text-xs text-slate-500">{r.description || r.id}</p>
          </div>
        </div>
      ),
    },
    {
      key: "permissions",
      header: "Permissions",
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.permissions.slice(0, 5).map((p) => (
            <Badge key={p} variant="accent">
              {p}
            </Badge>
          ))}
          {r.permissions.length > 5 && (
            <Badge variant="neutral">+{r.permissions.length - 5} more</Badge>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (
        <PermissionGate permission="settings:manage">
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setEditing(r);
                setDrawerOpen(true);
              }}
            >
              Edit Matrix
            </Button>
            {!r.isSystem && (
              <Button size="sm" variant="ghost" onClick={() => deleteMutation.mutate(r.id)}>
                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            )}
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles & RBAC Matrix"
        description="Manage staff roles and permissions."
        actions={
          <PermissionGate permission="settings:manage">
            <Button
              onClick={() => {
                setEditing(null);
                setDrawerOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Create Custom Role
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={rolesQuery.data?.roles ?? []}
        columns={columns}
        rowKey={(r) => r.id}
        loading={rolesQuery.isLoading}
        error={rolesQuery.error}
        onRetry={() => void rolesQuery.refetch()}
        emptyTitle="No roles defined"
        emptyDescription="Create custom roles to manage team permissions."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `Edit Role: ${editing.name}` : "Create Custom Role"}
        description="Choose permissions for this role."
        width="max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="role-form" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : "Save Role"}
            </Button>
          </>
        }
      >
        <form
          id="role-form"
          onSubmit={form.handleSubmit(onSubmit)}
          className="space-y-5"
          noValidate
        >
          <Field label="Role Name" required error={form.formState.errors.name?.message}>
            <Input {...form.register("name")} placeholder="e.g. Merchandising Editor" />
          </Field>
          <Field label="Description">
            <Input
              {...form.register("description")}
              placeholder="Can edit products and collections without accessing orders."
            />
          </Field>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">
              Permission Matrix ({selectedPerms.length} selected)
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {allPerms.map((perm) => {
                const checked = selectedPerms.includes(perm.key);
                return (
                  <div
                    key={perm.key}
                    className={`rounded-xl p-3 ring-1 transition ${
                      checked
                        ? "bg-indigo-50/70 ring-indigo-500/40"
                        : "bg-slate-50 ring-slate-200/70 hover:bg-slate-100"
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      label={
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {perm.key}
                        </span>
                      }
                      description={perm.description}
                      onCheckedChange={(next) =>
                        form.setValue(
                          "permissions",
                          next
                            ? [...selectedPerms, perm.key]
                            : selectedPerms.filter((p) => p !== perm.key),
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </form>
      </Drawer>
    </div>
  );
}

export function ApiKeysSettingsPage() {
  const { toast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [channelTarget, setChannelTarget] = useState<ApiKeyWithChannelsDTO | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyWithChannelsDTO | null>(null);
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
    if (drawerOpen) form.reset({ title: "", type: "publishable" });
  }, [drawerOpen, form]);

  function openChannelDrawer(key: ApiKeyWithChannelsDTO) {
    setChannelTarget(key);
    setSelectedChannelIds(key.salesChannelIds ?? []);
  }

  async function saveKeyChannels() {
    if (!channelTarget) return;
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
                onClick={() => setRevokeTarget(k)}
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

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Revoke API Key"
        description={`Revoking "${revokeTarget?.title ?? ""}" immediately invalidates all clients using this key. This cannot be undone.`}
        confirmLabel="Revoke Key"
        loading={revokeMutation.isPending}
        onConfirm={async () => {
          if (!revokeTarget) return;
          try {
            await revokeMutation.mutateAsync(revokeTarget.id);
            setRevokeTarget(null);
          } catch {
            // Handled by mutation onError toast
          }
        }}
      />

      <DialogModal
        open={Boolean(createdKey)}
        onClose={() => setCreatedKey(null)}
        ariaLabel="API key created"
      >
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[var(--zay-fg,#0f172a)]">
              API Key Created
            </h3>
            <p className="text-xs text-[var(--zay-fg-muted,#64748b)]">
              Copy the token for &ldquo;{createdKey?.title}&rdquo; now and store it securely.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-slate-900">
              {createdKey?.token}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (!createdKey) return;
                void navigator.clipboard.writeText(createdKey.token);
                toast.info("API token copied to clipboard.");
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </Button>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => setCreatedKey(null)}>Done</Button>
          </div>
        </div>
      </DialogModal>
    </div>
  );
}

export function PluginsSettingsPage() {
  const { data, isLoading, error, refetch } = useKernelMeta();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kernel & Plugins"
        description="Inspect loaded plugins, providers, and links."
      />

      {error ? (
        <QueryErrorCard error={error} onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <div className="grid gap-6 md:grid-cols-2">
          <Card className="space-y-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-20 w-full" />
          </Card>
          <Card className="space-y-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-20 w-full" />
          </Card>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Kernel Runtime</h2>
              <Badge variant="success">v{data.version}</Badge>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Framework</dt>
                <dd className="font-medium text-slate-900">
                  {data.framework === "zay" ? ADMIN_DEFAULTS.brandName : data.framework}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Persistence</dt>
                <dd className="font-mono text-slate-900">{data.persistence}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Auth</dt>
                <dd>
                  <Badge variant={data.authEnabled ? "success" : "neutral"}>
                    {data.authEnabled ? "Active" : "Dev Header"}
                  </Badge>
                </dd>
              </div>
            </dl>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Loaded Plugins ({data.plugins.length})
            </h2>
            {data.plugins.length === 0 ? (
              <p className="text-xs text-slate-500">
                No external plugins loaded in zay.config.ts. Scaffold one with{" "}
                <code className="font-mono">npx create-zay-plugin</code>.
              </p>
            ) : (
              <div className="space-y-2">
                {data.plugins.map((pl) => (
                  <div
                    key={pl.name}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2 font-medium text-slate-900">
                      <Blocks className="h-3.5 w-3.5 text-indigo-600" />
                      {pl.name}
                    </span>
                    <Badge variant="neutral">v{pl.version}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Registered Providers</h2>
            <div className="space-y-2">
              {Object.entries(data.providers).map(([kind, ids]) => (
                <div
                  key={kind}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-medium capitalize text-slate-700">{kind}</span>
                  <div className="flex flex-wrap gap-1">
                    {ids.map((id) => (
                      <Badge key={id} variant="accent">
                        {id}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Module Links ({data.links.length})
            </h2>
            <p className="text-xs text-slate-500">
              Decoupled cross-module link tables with zero SQL foreign keys.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {data.links.map((link) => (
                <Badge key={link.tableName} variant="neutral" className="font-mono">
                  {link.tableName}
                </Badge>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
