import { zodResolver } from "@hookform/resolvers/zod";
import { IconPlus as Plus, IconShield as Shield, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { RoleDefinition } from "@zay/types";
import { Alert, Badge, Button, Checkbox, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { hasPermissionMatch } from "@zay/utils";
import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { AuditLogSection } from "@/shared/components/AuditLogSection";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { useRbacPermissions, useRbacRoleMutations, useRbacRoles } from "../hooks/useSettings";
import { type RoleFormValues, roleFormSchema } from "../schemas/settings.schema";

type RoleOverlay = { type: "create" } | { type: "edit"; role: RoleDefinition };

export function RolesSettingsPage() {
  const confirm = useConfirm();
  const overlay = useDisclosure<RoleOverlay>();
  const list = useListParams();

  const activeOverlay = overlay.data;
  const drawerOpen = overlay.isOpen;
  const editing = activeOverlay?.type === "edit" ? activeOverlay.role : null;

  const rolesQuery = useRbacRoles({
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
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
    if (!drawerOpen) {
      return;
    }

    form.reset({
      name: editing?.name ?? "",
      description: editing?.description ?? "",
      permissions: editing ? [...editing.permissions] : ["orders:read", "products:read"],
    });
  }, [drawerOpen, editing, form]);

  async function onSubmit(vals: RoleFormValues) {
    await saveMutation.mutateAsync({ id: editing?.id, ...vals });
    overlay.close();
  }

  const selectedPerms = form.watch("permissions");
  const allPerms = permsQuery.data?.permissions ?? [];
  const isSystemRole = Boolean(editing?.isSystem);
  let drawerTitle = "Create Custom Role";

  if (editing) {
    drawerTitle = isSystemRole ? `Role Matrix: ${editing.name}` : `Edit Role: ${editing.name}`;
  }
  const matchedPermCount = allPerms.filter((perm) =>
    hasPermissionMatch(selectedPerms, perm.key),
  ).length;

  function togglePermission(permKey: string, next: boolean) {
    if (isSystemRole) {
      return;
    }

    if (next) {
      if (!selectedPerms.includes(permKey)) {
        form.setValue("permissions", [...selectedPerms, permKey], { shouldDirty: true });
      }

      return;
    }

    // Expand any wildcard permission that covers `permKey` into concrete sibling permissions
    const nextPerms = new Set<string>();

    for (const current of selectedPerms) {
      if (current === permKey) {
        continue;
      }

      if (hasPermissionMatch([current], permKey)) {
        for (const candidate of allPerms) {
          if (candidate.key !== permKey && hasPermissionMatch([current], candidate.key)) {
            nextPerms.add(candidate.key);
          }
        }
      } else {
        nextPerms.add(current);
      }
    }

    form.setValue("permissions", Array.from(nextPerms), { shouldDirty: true });
  }

  const openOverlay = overlay.open;
  const { mutateAsync: deleteRoleAsync, isPending: isDeletingRole } = deleteMutation;

  const columns = useMemo<DataTableColumn<RoleDefinition>[]>(
    () => [
      {
        key: "name",
        header: "Role",
        sortable: true,
        render: (r) => (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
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
        sortable: true,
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
                onClick={() => openOverlay({ type: "edit", role: r })}
              >
                {r.isSystem ? "View Matrix" : "Edit Matrix"}
              </Button>
              {!r.isSystem && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete role ${r.name}`}
                  disabled={isDeletingRole}
                  onClick={() => {
                    void confirm({
                      title: "Delete Role",
                      description: `Delete custom role "${r.name}"? Staff assigned only this role will lose its permissions.`,
                      confirmLabel: "Delete Role",
                      onConfirm: async () => {
                        await deleteRoleAsync(r.id);
                      },
                    });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                </Button>
              )}
            </div>
          </PermissionGate>
        ),
      },
    ],
    [confirm, deleteRoleAsync, isDeletingRole, openOverlay],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles & RBAC Matrix"
        description="Manage staff roles and permissions."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => overlay.open({ type: "create" })}>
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
        count={rolesQuery.data?.count ?? 0}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="role name"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No roles defined"
        emptyDescription="Create custom roles to manage team permissions."
      />

      <AuditLogSection
        resourceType="role"
        title="Change History"
        emptyMessage="No role changes recorded yet."
      />

      <Drawer
        open={drawerOpen}
        onClose={overlay.close}
        title={drawerTitle}
        description={
          isSystemRole
            ? "Inspect permissions granted by this built-in system role."
            : "Choose permissions for this role."
        }
        width="max-w-xl"
        footer={
          isSystemRole ? (
            <Button variant="secondary" onClick={overlay.close}>
              Close
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={overlay.close}>
                Cancel
              </Button>
              <Button type="submit" form="role-form" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? "Saving..." : "Save Role"}
              </Button>
            </>
          )
        }
      >
        <form
          id="role-form"
          onSubmit={form.handleSubmit(onSubmit)}
          className="space-y-5"
          noValidate
        >
          {isSystemRole && (
            <Alert variant="info">
              Built-in system roles are read-only. Create a custom role to tailor permissions.
            </Alert>
          )}
          <Field label="Role Name" required error={form.formState.errors.name?.message}>
            <Input
              {...form.register("name")}
              disabled={isSystemRole}
              placeholder="e.g. Merchandising Editor"
            />
          </Field>
          <Field label="Description">
            <Input
              {...form.register("description")}
              disabled={isSystemRole}
              placeholder="Can edit products and collections without accessing orders."
            />
          </Field>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">
              Permission Matrix ({matchedPermCount} of {allPerms.length} granted)
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {allPerms.map((perm) => {
                const checked = hasPermissionMatch(selectedPerms, perm.key);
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
                      disabled={isSystemRole}
                      label={
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {perm.key}
                        </span>
                      }
                      description={perm.description}
                      onCheckedChange={(next) => togglePermission(perm.key, next)}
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
