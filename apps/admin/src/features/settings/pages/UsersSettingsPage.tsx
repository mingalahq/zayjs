import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconCheck as Check,
  IconCopy as Copy,
  IconMailPlus as MailPlus,
  IconShield as Shield,
  IconTrash as Trash2,
  IconUser as User,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { StaffInviteDTO, StaffUserDTO } from "@zay/types";
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  useToast,
} from "@zay/ui";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useAuth } from "@/features/auth/context/AuthProvider";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";
import { useStaffInvites, useStaffUsers, useTeamMutations } from "../hooks/useOperations";
import { useRbacRoles } from "../hooks/useSettings";
import { type InviteFormValues, inviteFormSchema } from "../schemas/settings-schema";

type UsersOverlay = { type: "invite" } | { type: "roles"; user: StaffUserDTO };

export function UsersSettingsPage() {
  const { toast } = useToast();
  const { user: currentUser } = useAuth();
  const confirm = useConfirm();
  const overlay = useDisclosure<UsersOverlay>();
  const usersList = useListParams({ queryPrefix: "users" });
  const invitesList = useListParams({ queryPrefix: "invites" });
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sessionInviteTokens, setSessionInviteTokens] = useState<Record<string, string>>({});
  const [latestInvite, setLatestInvite] = useState<{
    id: string;
    email: string;
    token: string;
  } | null>(null);
  const wasInviteOpenRef = useRef(false);

  const activeOverlay = overlay.data;
  const inviteOpen = activeOverlay?.type === "invite";
  const roleTarget = activeOverlay?.type === "roles" ? activeOverlay.user : null;

  const usersQuery = useStaffUsers({
    q: usersList.debouncedSearch || undefined,
    sort: usersList.sortKey || undefined,
    direction: usersList.sortDirection,
  });
  const invitesQuery = useStaffInvites({
    q: invitesList.debouncedSearch || undefined,
    sort: invitesList.sortKey || undefined,
    direction: invitesList.sortDirection,
  });
  const rolesQuery = useRbacRoles();
  const { updateRolesMutation, deleteUserMutation, createInviteMutation, deleteInviteMutation } =
    useTeamMutations();

  const roles = rolesQuery.data?.roles ?? [];
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));

  const form = useForm<InviteFormValues>({
    resolver: zodResolver(inviteFormSchema),
    defaultValues: { email: "", roleId: "store_manager" },
  });

  useEffect(() => {
    if (inviteOpen && !wasInviteOpenRef.current) {
      form.reset({ email: "", roleId: roles[0]?.id ?? "store_manager" });
    }

    wasInviteOpenRef.current = inviteOpen;
  }, [inviteOpen, form, roles]);

  async function onCreateInvite(vals: InviteFormValues) {
    const result = await createInviteMutation.mutateAsync(vals);

    if (result.invite.token) {
      setSessionInviteTokens((prev) => ({ ...prev, [result.invite.id]: result.invite.token }));
      setLatestInvite({
        id: result.invite.id,
        email: result.invite.email,
        token: result.invite.token,
      });
    }

    overlay.close();
  }

  function openRoleDrawer(user: StaffUserDTO) {
    setSelectedRoles(user.roles);
    overlay.open({ type: "roles", user });
  }

  async function saveRoles() {
    if (!roleTarget || selectedRoles.length === 0) {
      return;
    }

    await updateRolesMutation.mutateAsync({
      id: roleTarget.id,
      roleIds: selectedRoles,
    });
    overlay.close();
  }

  function copyInviteToken(inv: { id: string; token: string }) {
    const rawToken = inv.token || sessionInviteTokens[inv.id] || "";

    if (!rawToken) {
      toast.error("Invitation link is only available immediately after creation.", {
        description: "Revoke this invite and create a new one to generate a fresh link.",
      });
      return;
    }

    const inviteUrl = `${window.location.origin}/invite?token=${encodeURIComponent(rawToken)}`;
    void navigator.clipboard.writeText(inviteUrl);
    setCopiedId(inv.id);
    toast.info("Invitation link copied to clipboard.");
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  const userColumns: DataTableColumn<StaffUserDTO>[] = [
    {
      key: "name",
      header: "Member",
      sortable: true,
      maxWidth: 220,
      text: (u) => (u.name ? `${u.name} - ${u.email}` : u.email),
      render: (u) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <User className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-slate-900">{u.name}</p>
            <p className="text-xs text-slate-500">{u.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: "roles",
      header: "Assigned Roles",
      sortable: true,
      render: (u) => (
        <div className="flex flex-wrap gap-1">
          {u.roles.map((r) => (
            <Badge key={r} variant="accent">
              {r}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Joined",
      sortable: true,
      nowrap: true,
      render: (u) => <span className="text-xs text-slate-500">{formatDateTime(u.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (u) => (
        <PermissionGate permission="settings:manage">
          <div className="flex items-center justify-end gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => openRoleDrawer(u)}>
              <Shield className="h-3.5 w-3.5" />
              Roles
            </Button>
            <Button
              size="sm"
              variant="danger"
              aria-label={`Remove ${u.name || u.email}`}
              disabled={deleteUserMutation.isPending || u.id === currentUser?.id}
              onClick={() => {
                void confirm({
                  title: "Remove Staff Account",
                  description: `Remove "${u.email}" from the admin team? Their active sessions will be revoked.`,
                  confirmLabel: "Remove Staff",
                  onConfirm: async () => {
                    await deleteUserMutation.mutateAsync(u.id);
                  },
                });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  const inviteColumns: DataTableColumn<StaffInviteDTO>[] = [
    {
      key: "email",
      header: "Email",
      maxWidth: 220,
      text: (inv) => inv.email,
      render: (inv) => {
        const rawToken = inv.token || sessionInviteTokens[inv.id] || "";
        return (
          <div>
            <p className="font-medium text-slate-900">{inv.email}</p>
            <p className="font-mono text-[11px] text-slate-400">
              {rawToken ? `${rawToken.slice(0, 18)}...` : inv.id}
            </p>
          </div>
        );
      },
    },
    {
      key: "roleId",
      header: "Role",
      sortable: true,
      render: (inv) => <Badge variant="neutral">{inv.roleId}</Badge>,
    },
    {
      key: "status",
      header: "Status",
      render: (inv) => <StatusBadge status={inv.acceptedAt ? "completed" : "pending"} />,
    },
    {
      key: "expiresAt",
      header: "Expires",
      sortable: true,
      nowrap: true,
      render: (inv) => (
        <span className="text-xs text-slate-500">{formatDateTime(inv.expiresAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (inv) => {
        const rawToken = inv.token || sessionInviteTokens[inv.id] || "";
        return (
          <PermissionGate permission="settings:manage">
            <div className="flex items-center justify-end gap-1.5">
              {!inv.acceptedAt && rawToken && (
                <Button size="sm" variant="secondary" onClick={() => copyInviteToken(inv)}>
                  {copiedId === inv.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy Link
                </Button>
              )}
              <Button
                size="sm"
                variant="danger"
                disabled={deleteInviteMutation.isPending}
                onClick={() => {
                  void confirm({
                    title: "Revoke Invitation",
                    description: `Revoke the pending staff invitation for "${inv.email}"?`,
                    confirmLabel: "Revoke Invite",
                    onConfirm: async () => {
                      await deleteInviteMutation.mutateAsync(inv.id);
                    },
                  });
                }}
              >
                Revoke
              </Button>
            </div>
          </PermissionGate>
        );
      },
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="Team & Invites"
        description="Manage admin staff accounts, RBAC roles, and pending invitations."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => overlay.open({ type: "invite" })}>
              <MailPlus className="h-4 w-4" />
              Invite Member
            </Button>
          </PermissionGate>
        }
      />

      {latestInvite && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium text-emerald-950">
                Invitation link for {latestInvite.email} (shown once)
              </p>
              <p className="mt-1 truncate font-mono text-xs text-emerald-800">
                {`${window.location.origin}/invite?token=${encodeURIComponent(latestInvite.token)}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => copyInviteToken(latestInvite)}>
                {copiedId === latestInvite.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy Link
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setLatestInvite(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        </div>
      )}

      <DataTable
        rows={usersQuery.data?.users ?? []}
        columns={userColumns}
        rowKey={(u) => u.id}
        loading={usersQuery.isLoading}
        error={usersQuery.error}
        onRetry={() => void usersQuery.refetch()}
        count={usersQuery.data?.count ?? 0}
        searchValue={usersList.search}
        onSearchChange={usersList.setSearch}
        searchableName="staff name or email"
        sortKey={usersList.sortKey}
        sortDirection={usersList.sortDirection}
        onSortChange={(sort) => usersList.setSort(sort.key, sort.direction)}
        emptyTitle="No staff users yet"
        emptyDescription="Invite team members with role-scoped admin access."
      />

      <div className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Invitations</h2>
          <p className="text-xs text-slate-500">
            Share invite tokens with staff to register via POST /auth/accept-invite.
          </p>
        </div>

        <DataTable
          rows={invitesQuery.data?.invites ?? []}
          columns={inviteColumns}
          rowKey={(inv) => inv.id}
          loading={invitesQuery.isLoading}
          error={invitesQuery.error}
          onRetry={() => void invitesQuery.refetch()}
          count={invitesQuery.data?.count ?? 0}
          searchValue={invitesList.search}
          onSearchChange={invitesList.setSearch}
          searchableName="invitation email"
          sortKey={invitesList.sortKey}
          sortDirection={invitesList.sortDirection}
          onSortChange={(sort) => invitesList.setSort(sort.key, sort.direction)}
          emptyTitle="No pending invites"
          emptyDescription="Pending team invitations appear here until accepted."
        />
      </div>

      <Drawer
        open={inviteOpen}
        onClose={overlay.close}
        title="Invite Team Member"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="invite-form" disabled={createInviteMutation.isPending}>
              {createInviteMutation.isPending ? "Creating..." : "Create Invite"}
            </Button>
          </>
        }
      >
        <form
          id="invite-form"
          onSubmit={form.handleSubmit(onCreateInvite)}
          className="space-y-4"
          noValidate
        >
          <Field label="Email" required error={form.formState.errors.email?.message}>
            <Input type="email" {...form.register("email")} placeholder="operator@store.com" />
          </Field>

          <Field label="Role" required error={form.formState.errors.roleId?.message}>
            <Controller
              control={form.control}
              name="roleId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => field.onChange(v)}
                  options={
                    roleOptions.length > 0
                      ? roleOptions
                      : [{ value: "store_manager", label: "Store Manager" }]
                  }
                />
              )}
            />
          </Field>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(roleTarget)}
        onClose={overlay.close}
        title={`Roles · ${roleTarget?.name ?? ""}`}
        description={roleTarget?.email}
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button
              disabled={updateRolesMutation.isPending || selectedRoles.length === 0}
              onClick={() => void saveRoles()}
            >
              {updateRolesMutation.isPending ? "Saving..." : "Save Roles"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          {roles.map((role) => {
            const checked = selectedRoles.includes(role.id);
            return (
              <div
                key={role.id}
                className="rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/70"
              >
                <Checkbox
                  label={role.name}
                  description={role.description}
                  checked={checked}
                  onCheckedChange={(next) =>
                    setSelectedRoles(
                      next
                        ? [...selectedRoles, role.id]
                        : selectedRoles.filter((id) => id !== role.id),
                    )
                  }
                />
              </div>
            );
          })}
        </div>
      </Drawer>
    </div>
  );
}
