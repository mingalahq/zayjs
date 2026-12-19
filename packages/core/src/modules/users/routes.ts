import { respond } from "@zay/module-sdk";
import type { ProviderRegistryLike, RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { applyListQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { UserInviteService } from "./service.js";

export function createUsersAdminRouter(
  service: UserInviteService,
  rbac: RbacServiceLike,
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
    const body = await parseJsonBody<{ roleIds: string[] }>(c);
    const user = await service.updateUserRoles(c.req.param("id"), body);

    if (!user) {
      throw new ZayHttpError(404, "NOT_FOUND", "User not found");
    }

    return respond.ok(c, { user });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const principal = c.get("principal");

    if (principal?.id === id) {
      throw new ZayHttpError(400, "SELF_DELETE", "Cannot remove your own account");
    }

    const deleted = await service.deleteUser(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "User not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createInvitesAdminRouter(
  service: UserInviteService,
  rbac: RbacServiceLike,
  providers?: ProviderRegistryLike,
  notificationProviderId?: string,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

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
        const origin = c.req.header("origin")?.replace(/\/+$/, "") ?? "http://localhost:5173";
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
      } catch {
        // Non-blocking notification
      }
    }

    return respond.created(c, { invite });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await service.deleteInvite(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Invite not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createInviteAcceptRouter(service: UserInviteService): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.post("/accept-invite", async (c) => {
    const body = await parseJsonBody<{
      token: string;
      name: string;
      password: string;
    }>(c);

    try {
      const result = await service.acceptInvite(body);
      return respond.created(c, result);
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        throw err;
      }

      throw new ZayHttpError(
        400,
        "INVALID_INVITE",
        err instanceof Error ? err.message : String(err),
      );
    }
  });

  return router;
}
