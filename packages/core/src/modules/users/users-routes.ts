import { buildOriginUrl, PORTS } from "@zay/config";
import { respond } from "@zay/module-sdk";
import type { ProviderRegistryLike, RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { applyListQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { getDiagnosticMessage } from "#kernel/diagnostics";
import { zayLogger } from "#kernel/logger";
import { type AuditLogService, computeFieldDiff } from "#modules/platform/audit-log-service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { UserInviteService } from "./users-service.js";

export function createUsersAdminRouter(
  service: UserInviteService,
  rbac: RbacServiceLike,
  auditLogService?: AuditLogService,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const params = parsePagination(c);
    const users = applyListQuery(await service.listUsers(), params, {
      searchText: (user) => `${user.name} ${user.email} ${user.role} ${user.roles.join(" ")}`,
      sortFields: {
        name: (user) => user.name,
        email: (user) => user.email,
        role: (user) => user.role,
        roles: (user) => user.roles.join(" "),
        createdAt: (user) => user.createdAt,
      },
    });
    return respond.ok(c, { users, count: users.length });
  });

  router.patch("/:id/roles", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const before = await service.retrieveUser(id);
    const body = await parseJsonBody<{ roleIds: string[] }>(c);
    const user = await service.updateUserRoles(id, body);

    if (!user) {
      throw new ZayHttpError(404, "NOT_FOUND", "User not found");
    }

    await auditLogService?.recordFromContext(c, {
      action: "user.roles_updated",
      resourceType: "user",
      resourceId: user.id,
      resourceLabel: user.email,
      diff: computeFieldDiff(
        { roles: before?.roles ?? [], role: before?.role ?? null },
        { roles: user.roles, role: user.role },
      ),
    });

    return respond.ok(c, { user });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const principal = c.get("principal");

    if (principal?.id === id) {
      throw new ZayHttpError(400, "SELF_DELETE", "Cannot remove your own account");
    }

    const before = await service.retrieveUser(id);
    const deleted = await service.deleteUser(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "User not found");
    }

    await auditLogService?.recordFromContext(c, {
      action: "user.deleted",
      resourceType: "user",
      resourceId: id,
      resourceLabel: before?.email ?? id,
      diff: computeFieldDiff(before ? { email: before.email, roles: before.roles } : null, null),
    });

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createInvitesAdminRouter(
  service: UserInviteService,
  rbac: RbacServiceLike,
  providers?: ProviderRegistryLike,
  notificationProviderId?: string,
  allowedOrigins: string[] = [],
  auditLogService?: AuditLogService,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();
  const normalizedAllowed = allowedOrigins.map((o) => o.replace(/\/+$/, ""));

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const params = parsePagination(c);
    const invites = applyListQuery(await service.listInvites(), params, {
      searchText: (invite) =>
        `${invite.email} ${invite.roleId} ${invite.acceptedAt ? "accepted" : "pending"}`,
      sortFields: {
        email: (invite) => invite.email,
        roleId: (invite) => invite.roleId,
        createdAt: (invite) => invite.createdAt,
        expiresAt: (invite) => invite.expiresAt,
        acceptedAt: (invite) => invite.acceptedAt,
      },
    });
    return respond.ok(c, { invites, count: invites.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<{ email: string; roleId: string }>(c);
    const principal = c.get("principal");
    const invite = await service.createInvite(body, principal?.email ?? principal?.id ?? null);

    if (providers) {
      try {
        const requestedOrigin = c.req.header("origin")?.replace(/\/+$/, "");
        const origin =
          requestedOrigin && normalizedAllowed.includes(requestedOrigin)
            ? requestedOrigin
            : (normalizedAllowed[0] ?? buildOriginUrl(PORTS.admin));
        const notifier = notificationProviderId
          ? providers.get("notification", notificationProviderId)
          : providers.getNotificationByChannel("email");
        await notifier.send({
          to: invite.email,
          channel: "email",
          template: "admin.staff_invite",
          subject: "You have been invited to Zay Admin",
          data: {
            roleId: invite.roleId,
            inviteUrl: `${origin}/invite?token=${invite.token}`,
            token: invite.token,
            expiresAt: invite.expiresAt,
          },
        });
      } catch (err) {
        zayLogger.warn("[zay:users] Failed to send staff invite notification", {
          inviteId: invite.id,
          error: getDiagnosticMessage(err),
        });
      }
    }

    await auditLogService?.recordFromContext(c, {
      action: "invite.created",
      resourceType: "invite",
      resourceId: invite.id,
      resourceLabel: invite.email,
      diff: computeFieldDiff(null, { email: invite.email, roleId: invite.roleId }),
    });

    return respond.created(c, { invite });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await service.deleteInvite(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Invite not found");
    }

    await auditLogService?.recordFromContext(c, {
      action: "invite.deleted",
      resourceType: "invite",
      resourceId: id,
      resourceLabel: id,
    });

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}
