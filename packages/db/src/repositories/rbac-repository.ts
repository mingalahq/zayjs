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
    if (definitions.length === 0) {
      return;
    }

    await this.db
      .insert(zayPermissions)
      .values(
        definitions.map((definition) => ({
          key: definition.key,
          description: definition.description,
          module: definition.module ?? "core",
        })),
      )
      .onConflictDoNothing();
  }

  async upsertRole(role: RoleDefinition): Promise<RoleDefinition> {
    const now = new Date();
    const uniquePerms = Array.from(new Set(role.permissions));

    return this.db.transaction(async (tx) => {
      // Ensure every permission key (including wildcards like "*" or "orders:*") exists before FK insert
      if (uniquePerms.length > 0) {
        await tx
          .insert(zayPermissions)
          .values(
            uniquePerms.map((key) => ({
              key,
              description: `Permission ${key}`,
              module: key.includes(":") ? (key.split(":")[0] ?? "core") : "core",
            })),
          )
          .onConflictDoNothing();
      }

      await tx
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

      await tx.delete(zayRolePermissions).where(eq(zayRolePermissions.roleId, role.id));

      if (uniquePerms.length > 0) {
        await tx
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
    });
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
    const unique = Array.from(new Set(roleIds));

    await this.db.transaction(async (tx) => {
      await tx.delete(zayUserRoles).where(eq(zayUserRoles.userId, userId));

      if (unique.length > 0) {
        await tx
          .insert(zayUserRoles)
          .values(unique.map((roleId) => ({ userId, roleId })))
          .onConflictDoNothing();
      }
    });
  }
}
