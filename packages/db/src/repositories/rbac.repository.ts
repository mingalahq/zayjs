import type { PermissionDefinition, PermissionString, RoleDefinition } from "@zay/types";
import { eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { zayPermissions, zayRolePermissions, zayRoles, zayUserRoles } from "../schemas/rbac.js";

export interface RbacRepository {
  listRoles(): Promise<RoleDefinition[]>;
  upsertPermissions(definitions: PermissionDefinition[]): Promise<void>;
  upsertRole(role: RoleDefinition): Promise<RoleDefinition>;
  deleteRole(id: string): Promise<boolean>;
  getUserRoleIds(userId: string): Promise<string[]>;
  setUserRoles(userId: string, roleIds: string[]): Promise<void>;
}

export class PostgresRbacRepository implements RbacRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async listRoles(): Promise<RoleDefinition[]> {
    const roleRows = await this.db.select().from(zayRoles);

    if (roleRows.length === 0) {
      return [];
    }

    const roleIds = roleRows.map((r) => r.id);
    const permRows = await this.db
      .select()
      .from(zayRolePermissions)
      .where(inArray(zayRolePermissions.roleId, roleIds));

    const permsByRole = new Map<string, PermissionString[]>();

    for (const p of permRows) {
      const list = permsByRole.get(p.roleId) ?? [];
      list.push(p.permissionKey as PermissionString);
      permsByRole.set(p.roleId, list);
    }

    return roleRows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissions: permsByRole.get(r.id) ?? [],
    }));
  }

  async upsertPermissions(definitions: PermissionDefinition[]): Promise<void> {
    for (const def of definitions) {
      await this.db
        .insert(zayPermissions)
        .values({
          key: def.key,
          description: def.description,
          module: def.module ?? "core",
        })
        .onConflictDoNothing();
    }
  }

  async upsertRole(role: RoleDefinition): Promise<RoleDefinition> {
    const now = new Date();

    // Ensure every permission key (including wildcards like "*" or "orders:*") exists before FK insert
    for (const key of role.permissions) {
      await this.db
        .insert(zayPermissions)
        .values({
          key,
          description: `Permission ${key}`,
          module: key.includes(":") ? (key.split(":")[0] ?? "core") : "core",
        })
        .onConflictDoNothing();
    }

    await this.db
      .insert(zayRoles)
      .values({
        id: role.id,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem ?? false,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: zayRoles.id,
        set: {
          name: role.name,
          description: role.description,
          updatedAt: now,
        },
      });

    await this.db.delete(zayRolePermissions).where(eq(zayRolePermissions.roleId, role.id));

    const uniquePerms = Array.from(new Set(role.permissions));

    if (uniquePerms.length > 0) {
      await this.db
        .insert(zayRolePermissions)
        .values(
          uniquePerms.map((permissionKey) => ({
            roleId: role.id,
            permissionKey,
          })),
        )
        .onConflictDoNothing();
    }

    return { ...role, permissions: uniquePerms };
  }

  async deleteRole(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(zayRoles)
      .where(eq(zayRoles.id, id))
      .returning({ id: zayRoles.id });

    return rows.length > 0;
  }

  async getUserRoleIds(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ roleId: zayUserRoles.roleId })
      .from(zayUserRoles)
      .where(eq(zayUserRoles.userId, userId));

    return rows.map((r) => r.roleId);
  }

  async setUserRoles(userId: string, roleIds: string[]): Promise<void> {
    await this.db.delete(zayUserRoles).where(eq(zayUserRoles.userId, userId));
    const unique = Array.from(new Set(roleIds));

    if (unique.length > 0) {
      await this.db
        .insert(zayUserRoles)
        .values(unique.map((roleId) => ({ userId, roleId })))
        .onConflictDoNothing();
    }
  }
}
