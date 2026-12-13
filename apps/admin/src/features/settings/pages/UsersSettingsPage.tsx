import { zodResolver } from "@hookform/resolvers/zod";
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
import { Check, Copy, MailPlus, Shield, Trash2, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useAuth } from "@/features/auth/context/AuthProvider";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { formatDateTime } from "@/shared/lib/format";
import { useStaffInvites, useStaffUsers, useTeamMutations } from "../hooks/useOperations";
import { useRbacRoles } from "../hooks/useSettings";
import { type InviteFormValues, inviteFormSchema } from "../schemas/settings.schema";

export function UsersSettingsPage() {
  const { toast } = useToast();
  const { user: currentUser } = useAuth();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleTarget, setRoleTarget] = useState<StaffUserDTO | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<StaffUserDTO | null>(null);
  const [revokeInviteTarget, setRevokeInviteTarget] = useState<StaffInviteDTO | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const wasInviteOpenRef = useRef(false);

  const usersQuery = useStaffUsers();
  const invitesQuery = useStaffInvites();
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
    await createInviteMutation.mutateAsync(vals);
    setInviteOpen(false);
  }

  function openRoleDrawer(user: StaffUserDTO) {
    setRoleTarget(user);
    setSelectedRoles(user.roles);
  }

  async function saveRoles() {
    if (!roleTarget || selectedRoles.length === 0) return;
    await updateRolesMutation.mutateAsync({
      id: roleTarget.id,
      roleIds: selectedRoles,
    });
    setRoleTarget(null);
  }

  function copyInviteToken(inv: StaffInviteDTO) {
    const inviteUrl = `${window.location.origin}/invite?token=${encodeURIComponent(inv.token)}`;
    void navigator.clipboard.writeText(inviteUrl);
    setCopiedId(inv.id);
    toast.info("Invitation link copied to clipboard.");
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  const userColumns: DataTableColumn<StaffUserDTO>[] = [
    {
      key: "user",
      header: "Member",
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
              onClick={() => setDeleteUserTarget(u)}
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
      render: (inv) => (
        <div>
          <p className="font-medium text-slate-900">{inv.email}</p>
          <p className="font-mono text-[11px] text-slate-400">{inv.token.slice(0, 18)}...</p>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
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
      render: (inv) => (
        <span className="text-xs text-slate-500">{formatDateTime(inv.expiresAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (inv) => (
        <PermissionGate permission="settings:manage">
          <div className="flex items-center justify-end gap-1.5">
            {!inv.acceptedAt && (
              <Button size="sm" variant="secondary" onClick={() => copyInviteToken(inv)}>
                {copiedId === inv.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy Token
              </Button>
            )}
            <Button
              size="sm"
              variant="danger"
              disabled={deleteInviteMutation.isPending}
              onClick={() => setRevokeInviteTarget(inv)}
            >
              Revoke
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="Team & Invites"
        description="Manage admin staff accounts, RBAC roles, and pending invitations."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => setInviteOpen(true)}>
              <MailPlus className="h-4 w-4" />
              Invite Member
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={usersQuery.data?.users ?? []}
        columns={userColumns}
        rowKey={(u) => u.id}
        loading={usersQuery.isLoading}
        error={usersQuery.error}
        onRetry={() => void usersQuery.refetch()}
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
          emptyTitle="No pending invites"
          emptyDescription="Pending team invitations appear here until accepted."
        />
      </div>

      <Drawer
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Team Member"
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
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
        onClose={() => setRoleTarget(null)}
        title={`Roles · ${roleTarget?.name ?? ""}`}
        description={roleTarget?.email}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRoleTarget(null)}>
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

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        onClose={() => setDeleteUserTarget(null)}
        title="Remove Staff Account"
        description={`Remove "${deleteUserTarget?.email ?? ""}" from the admin team? Their active sessions will be revoked.`}
        confirmLabel="Remove Staff"
        loading={deleteUserMutation.isPending}
        onConfirm={async () => {
          if (!deleteUserTarget) return;
          try {
            await deleteUserMutation.mutateAsync(deleteUserTarget.id);
            setDeleteUserTarget(null);
          } catch {
            // Handled by mutation onError toast
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(revokeInviteTarget)}
        onClose={() => setRevokeInviteTarget(null)}
        title="Revoke Invitation"
        description={`Revoke the pending staff invitation for "${revokeInviteTarget?.email ?? ""}"?`}
        confirmLabel="Revoke Invite"
        loading={deleteInviteMutation.isPending}
        onConfirm={async () => {
          if (!revokeInviteTarget) return;
          try {
            await deleteInviteMutation.mutateAsync(revokeInviteTarget.id);
            setRevokeInviteTarget(null);
          } catch {
            // Handled by mutation onError toast
          }
        }}
      />
    </div>
  );
}
