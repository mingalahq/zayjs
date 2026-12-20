import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { CreateInviteInput, StaffInviteDTO, StaffUserDTO } from "@zay/types";
import { and, desc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { authSessions, authUsers } from "../schemas/auth.js";
import { staffInvites } from "../schemas/platform.js";
import { zayUserRoles } from "../schemas/rbac.js";

export interface UserInviteRepository {
  listStaffUsers(): Promise<StaffUserDTO[]>;
  findStaffUserById(id: string): Promise<StaffUserDTO | null>;
  createStaffUser(input: {
    id?: string;
    name: string;
    email: string;
    roleIds: string[];
  }): Promise<StaffUserDTO>;
  updateUserRoles(userId: string, roleIds: string[]): Promise<StaffUserDTO | null>;
  revokeUserSessions(userId: string): Promise<number>;
  deleteStaffUser(userId: string): Promise<boolean>;
  listInvites(): Promise<StaffInviteDTO[]>;
  findInviteByToken(token: string): Promise<StaffInviteDTO | null>;
  createInvite(input: CreateInviteInput, invitedBy?: string | null): Promise<StaffInviteDTO>;
  markInviteAccepted(id: string): Promise<StaffInviteDTO | null>;
  deleteInvite(id: string): Promise<boolean>;
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REVOKED_ROLE = "revoked";
const NON_ADMIN_ROLES = new Set(["customer", "none", REVOKED_ROLE]);

function hashInviteToken(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);

  if (bufA.length !== bufB.length) {
    return false;
  }

  return timingSafeEqual(bufA, bufB);
}

function resolveFallbackRoles(role: string): string[] {
  return NON_ADMIN_ROLES.has(role) ? [] : [role];
}

export class PostgresUserInviteRepository implements UserInviteRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toInviteDTO(
    row: typeof staffInvites.$inferSelect,
    oneTimeToken?: string,
  ): StaffInviteDTO {
    return {
      id: row.id,
      email: row.email,
      roleId: row.roleId,
      token: oneTimeToken ?? "",
      invitedBy: row.invitedBy ?? null,
      acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listStaffUsers(): Promise<StaffUserDTO[]> {
    const rows = await this.db
      .select()
      .from(authUsers)
      .where(ne(authUsers.role, "customer"))
      .orderBy(desc(authUsers.createdAt));

    if (rows.length === 0) {
      return [];
    }

    const ids = rows.map((r) => r.id);
    const roleRows = await this.db
      .select()
      .from(zayUserRoles)
      .where(inArray(zayUserRoles.userId, ids));

    const rolesByUser = new Map<string, string[]>();

    for (const rr of roleRows) {
      const list = rolesByUser.get(rr.userId) ?? [];
      list.push(rr.roleId);
      rolesByUser.set(rr.userId, list);
    }

    return rows.map((r) => {
      const assigned = rolesByUser.get(r.id);
      const roles = assigned && assigned.length > 0 ? assigned : resolveFallbackRoles(r.role);

      return {
        id: r.id,
        name: r.name,
        email: r.email,
        role: r.role,
        roles,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async findStaffUserById(id: string): Promise<StaffUserDTO | null> {
    const [row] = await this.db.select().from(authUsers).where(eq(authUsers.id, id)).limit(1);

    if (!row) {
      return null;
    }

    const roleRows = await this.db.select().from(zayUserRoles).where(eq(zayUserRoles.userId, id));
    const roles =
      roleRows.length > 0 ? roleRows.map((r) => r.roleId) : resolveFallbackRoles(row.role);

    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      roles,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createStaffUser(input: {
    id?: string;
    name: string;
    email: string;
    roleIds: string[];
  }): Promise<StaffUserDTO> {
    const uniqueRoles = Array.from(new Set(input.roleIds));
    const primaryRole = uniqueRoles[0] ?? "viewer";
    const id = input.id ?? generateEntityId("usr");
    const now = new Date();
    const normalizedEmail = input.email.toLowerCase();

    return this.db.transaction(async (tx) => {
      await tx
        .insert(authUsers)
        .values({
          id,
          name: input.name,
          email: normalizedEmail,
          role: primaryRole,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: authUsers.email,
          set: { name: input.name, role: primaryRole, updatedAt: now },
        });

      const [saved] = await tx
        .select()
        .from(authUsers)
        .where(eq(authUsers.email, normalizedEmail))
        .limit(1);
      const resolvedId = saved?.id ?? id;

      await tx.delete(zayUserRoles).where(eq(zayUserRoles.userId, resolvedId));

      if (uniqueRoles.length > 0) {
        await withPersistenceErrors(() =>
          tx
            .insert(zayUserRoles)
            .values(uniqueRoles.map((roleId) => ({ userId: resolvedId, roleId })))
            .onConflictDoNothing(),
        );
      }

      return {
        id: resolvedId,
        name: saved?.name ?? input.name,
        email: saved?.email ?? normalizedEmail,
        role: primaryRole,
        roles: uniqueRoles.length > 0 ? uniqueRoles : [primaryRole],
        createdAt: (saved?.createdAt ?? now).toISOString(),
      };
    });
  }

  async updateUserRoles(userId: string, roleIds: string[]): Promise<StaffUserDTO | null> {
    const uniqueRoles = Array.from(new Set(roleIds));
    const primaryRole = uniqueRoles[0] ?? REVOKED_ROLE;

    return this.db.transaction(async (tx) => {
      const [existing] = await tx.select().from(authUsers).where(eq(authUsers.id, userId)).limit(1);

      if (!existing) {
        return null;
      }

      await tx
        .update(authUsers)
        .set({ role: primaryRole, updatedAt: new Date() })
        .where(eq(authUsers.id, userId));

      await tx.delete(zayUserRoles).where(eq(zayUserRoles.userId, userId));

      if (uniqueRoles.length > 0) {
        await tx
          .insert(zayUserRoles)
          .values(uniqueRoles.map((roleId) => ({ userId, roleId })))
          .onConflictDoNothing();
      } else {
        await tx.delete(authSessions).where(eq(authSessions.userId, userId));
      }

      return {
        id: existing.id,
        name: existing.name,
        email: existing.email,
        role: primaryRole,
        roles: uniqueRoles,
        createdAt: existing.createdAt.toISOString(),
      };
    });
  }

  async revokeUserSessions(userId: string): Promise<number> {
    const deleted = await this.db
      .delete(authSessions)
      .where(eq(authSessions.userId, userId))
      .returning({ id: authSessions.id });

    return deleted.length;
  }

  async deleteStaffUser(userId: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      await tx.delete(zayUserRoles).where(eq(zayUserRoles.userId, userId));
      await tx.delete(authSessions).where(eq(authSessions.userId, userId));
      const deleted = await tx
        .delete(authUsers)
        .where(eq(authUsers.id, userId))
        .returning({ id: authUsers.id });

      return deleted.length > 0;
    });
  }

  async listInvites(): Promise<StaffInviteDTO[]> {
    const rows = await this.db.select().from(staffInvites).orderBy(desc(staffInvites.createdAt));
    return rows.map((r) => this.toInviteDTO(r));
  }

  async findInviteByToken(token: string): Promise<StaffInviteDTO | null> {
    if (!token || token.startsWith("sha256:")) {
      return null;
    }

    const hashed = hashInviteToken(token);
    const [row] = await this.db
      .select()
      .from(staffInvites)
      .where(or(eq(staffInvites.token, hashed), eq(staffInvites.token, token)))
      .limit(1);

    if (!row) {
      return null;
    }

    if (row.token.startsWith("sha256:")) {
      if (!safeTokenEquals(row.token, hashed)) {
        return null;
      }
    } else if (!safeTokenEquals(row.token, token)) {
      return null;
    }

    return this.toInviteDTO(row);
  }

  async createInvite(input: CreateInviteInput, invitedBy?: string | null): Promise<StaffInviteDTO> {
    const now = new Date();
    const rawToken = `inv_${randomBytes(18).toString("hex")}`;
    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(staffInvites)
        .values({
          id: generateEntityId("inv"),
          email: input.email.toLowerCase(),
          roleId: input.roleId,
          token: hashInviteToken(rawToken),
          invitedBy: invitedBy ?? null,
          expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
          createdAt: now,
        })
        .returning(),
    );

    return this.toInviteDTO(row!, rawToken);
  }

  async markInviteAccepted(id: string): Promise<StaffInviteDTO | null> {
    const now = new Date();
    const [row] = await this.db
      .update(staffInvites)
      .set({ acceptedAt: now })
      .where(
        and(
          eq(staffInvites.id, id),
          isNull(staffInvites.acceptedAt),
          gt(staffInvites.expiresAt, now),
        ),
      )
      .returning();

    return row ? this.toInviteDTO(row) : null;
  }

  async deleteInvite(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(staffInvites)
      .where(eq(staffInvites.id, id))
      .returning({ id: staffInvites.id });

    return rows.length > 0;
  }
}
