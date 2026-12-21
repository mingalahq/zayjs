import { respond } from "@zay/module-sdk";
import {
  createRoleSchema,
  type PermissionString,
  type RbacPrincipal,
  updateRoleSchema,
} from "@zay/types";
import { Hono } from "hono";
import { applyListQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import { type AuditLogService, computeFieldDiff } from "./audit-log-service.js";

export function createRbacAdminRouter(
  rbac: RbacService,
  auditLogService?: AuditLogService,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/permissions", requirePermission(rbac, "settings:read"), (c) => {
    const permissions = rbac.listPermissions();

    return respond.ok(c, { permissions, count: permissions.length });
  });

  router.get("/roles", requirePermission(rbac, "settings:read"), (c) => {
    const params = parsePagination(c);
    const roles = applyListQuery(rbac.listRoles(), params, {
      searchText: (role) =>
        `${role.name} ${role.description} ${role.id} ${role.permissions.join(" ")}`,
      sortFields: {
        name: (role) => role.name,
        id: (role) => role.id,
        isSystem: (role) => role.isSystem,
        permissions: (role) => role.permissions.join(" "),
      },
    });

    return respond.ok(c, { roles, count: roles.length });
  });

  router.post("/roles", requirePermission(rbac, "settings:manage"), async (c) => {
    const parsed = await parseJsonBody(c, createRoleSchema);
    const id =
      parsed.id ??
      parsed.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
    const role = await rbac.saveRole({
      id,
      name: parsed.name,
      description: parsed.description,
      permissions: parsed.permissions as PermissionString[],
      isSystem: false,
    });

    if (auditLogService) {
      await auditLogService.recordFromContext(c, {
        action: "role.created",
        resourceType: "role",
        resourceId: role.id,
        resourceLabel: role.name,
        diff: computeFieldDiff(null, {
          name: role.name,
          description: role.description,
          permissions: role.permissions,
        }),
      });
    }

    return respond.created(c, { role });
  });

  router.patch("/roles/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const existing = rbac.listRoles().find((r) => r.id === id);

    if (!existing) {
      throw new ZayHttpError(404, "NOT_FOUND", "Role not found");
    }

    if (existing.isSystem) {
      throw new ZayHttpError(403, "FORBIDDEN", "Built-in system roles cannot be modified");
    }

    const parsed = await parseJsonBody(c, updateRoleSchema);
    const updated = await rbac.saveRole({
      ...existing,
      name: parsed.name ?? existing.name,
      description: parsed.description ?? existing.description,
      permissions: (parsed.permissions as PermissionString[] | undefined) ?? existing.permissions,
    });

    if (auditLogService) {
      const diff = computeFieldDiff(
        {
          name: existing.name,
          description: existing.description,
          permissions: existing.permissions,
        },
        {
          name: updated.name,
          description: updated.description,
          permissions: updated.permissions,
        },
      );

      if (Object.keys(diff.changes).length > 0) {
        await auditLogService.recordFromContext(c, {
          action: "role.updated",
          resourceType: "role",
          resourceId: updated.id,
          resourceLabel: updated.name,
          diff,
        });
      }
    }

    return respond.ok(c, { role: updated });
  });

  router.delete("/roles/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const existing = rbac.listRoles().find((r) => r.id === id);

    if (!existing) {
      throw new ZayHttpError(404, "NOT_FOUND", "Role not found");
    }

    if (existing.isSystem) {
      throw new ZayHttpError(400, "SYSTEM_ROLE", "Cannot delete built-in system role");
    }

    await rbac.removeRole(id);

    if (auditLogService) {
      await auditLogService.recordFromContext(c, {
        action: "role.deleted",
        resourceType: "role",
        resourceId: existing.id,
        resourceLabel: existing.name,
        diff: computeFieldDiff(
          {
            name: existing.name,
            description: existing.description,
            permissions: existing.permissions,
          },
          null,
        ),
      });
    }

    return respond.ok(c, { id, deleted: true });
  });

  router.get("/me", (c) => {
    const principal: RbacPrincipal | null = c.get("principal");

    if (!principal) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required",
      });
    }

    return respond.ok(c, {
      principal,
      permissions: rbac.resolvePermissions(principal),
      roles: rbac.listRoles(),
    });
  });

  return router;
}
