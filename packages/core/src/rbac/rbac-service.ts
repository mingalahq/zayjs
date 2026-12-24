import type { RbacRepository } from "@zay/db/internal";
import type {
  PermissionDefinition,
  PermissionString,
  RbacPrincipal,
  RbacServiceLike,
  RoleDefinition,
} from "@zay/types";
import { hasPermissionMatch, matchPermission } from "@zay/utils";

export { matchPermission };

export const CORE_PERMISSIONS: PermissionDefinition[] = [
  { key: "orders:read", description: "View orders and order details", module: "order" },
  { key: "orders:write", description: "Create, edit, and manage orders", module: "order" },
  { key: "orders:capture", description: "Capture authorized order payments", module: "order" },
  { key: "orders:refund", description: "Issue monetary refunds on orders", module: "order" },
  {
    key: "products:read",
    description: "View products, variants, and collections",
    module: "product",
  },
  { key: "products:write", description: "Create, edit, and delete products", module: "product" },
  { key: "customers:read", description: "View customer profiles and groups", module: "customer" },
  {
    key: "customers:write",
    description: "Manage customer profiles and groups",
    module: "customer",
  },
  {
    key: "inventory:read",
    description: "View stock locations and reservations",
    module: "inventory",
  },
  {
    key: "inventory:write",
    description: "Adjust stock levels and reservations",
    module: "inventory",
  },
  { key: "fulfillment:read", description: "View shipments and tracking", module: "fulfillment" },
  { key: "fulfillment:write", description: "Create and cancel shipments", module: "fulfillment" },
  { key: "settings:read", description: "View kernel metadata and store settings", module: "core" },
  {
    key: "settings:manage",
    description: "Modify roles, providers, and system settings",
    module: "core",
  },
];

export const DEFAULT_ROLES: RoleDefinition[] = [
  {
    id: "super_admin",
    name: "Super Admin",
    description: "Unrestricted access to all admin resources and plugins",
    permissions: ["*"],
    isSystem: true,
  },
  {
    id: "store_manager",
    name: "Store Manager",
    description: "Full operational control of products, orders, customers, and inventory",
    permissions: [
      "orders:*",
      "products:*",
      "customers:*",
      "inventory:*",
      "fulfillment:*",
      "settings:read",
    ],
    isSystem: true,
  },
  {
    id: "fulfillment_staff",
    name: "Fulfillment Staff",
    description: "View orders and manage inventory and shipments",
    permissions: [
      "orders:read",
      "inventory:read",
      "inventory:write",
      "fulfillment:read",
      "fulfillment:write",
    ],
    isSystem: true,
  },
  {
    id: "viewer",
    name: "Read-Only Viewer",
    description: "Read-only access to catalog, orders, and customers",
    permissions: ["orders:read", "products:read", "customers:read", "inventory:read"],
    isSystem: true,
  },
];

export class RbacService implements RbacServiceLike {
  private readonly permissions = new Map<PermissionString, PermissionDefinition>();
  private readonly roles = new Map<string, RoleDefinition>();

  constructor(private readonly repo?: RbacRepository) {
    this.registerPermissions(CORE_PERMISSIONS);

    for (const role of DEFAULT_ROLES) {
      this.registerRole(role);
    }
  }

  /**
   * Synchronizes built-in permissions/roles with PostgreSQL (or configured store)
   * and hydrates any custom roles created in previous runs.
   */
  async hydrateFromStore(): Promise<void> {
    if (!this.repo) {
      return;
    }

    await this.repo.upsertPermissions(this.listPermissions());
    const stored = await this.repo.listRoles();
    const storedById = new Map(stored.map((r) => [r.id, r]));

    for (const role of this.roles.values()) {
      if (!storedById.has(role.id)) {
        await this.repo.upsertRole(role);
      }
    }

    const hydrated = await this.repo.listRoles();
    const hydratedIds = new Set(hydrated.map((r) => r.id));

    for (const [id, existing] of this.roles.entries()) {
      if (!existing.isSystem && !hydratedIds.has(id)) {
        this.roles.delete(id);
      }
    }

    for (const role of hydrated) {
      this.roles.set(role.id, role);
    }
  }

  async saveRole(role: RoleDefinition): Promise<RoleDefinition> {
    const existing = this.roles.get(role.id);

    if (existing?.isSystem) {
      throw new Error(`System role "${role.id}" cannot be modified`);
    }

    const saved = this.repo ? await this.repo.upsertRole(role) : role;
    this.roles.set(saved.id, saved);

    return saved;
  }

  async removeRole(id: string): Promise<boolean> {
    const existing = this.roles.get(id);

    if (existing?.isSystem) {
      throw new Error(`System role "${id}" cannot be deleted`);
    }

    if (this.repo) {
      await this.repo.deleteRole(id);
    }

    return this.roles.delete(id);
  }

  registerPermissions(definitions: PermissionDefinition[]): void {
    for (const def of definitions) {
      this.permissions.set(def.key, def);
    }
  }

  unregisterPermission(key: PermissionString): boolean {
    return this.permissions.delete(key);
  }

  registerRole(role: RoleDefinition): void {
    const existing = this.roles.get(role.id);

    if (existing?.isSystem) {
      throw new Error(`System role "${role.id}" cannot be overwritten`);
    }

    this.roles.set(role.id, role);
  }

  deleteRole(id: string): boolean {
    const existing = this.roles.get(id);

    if (existing?.isSystem) {
      throw new Error(`System role "${id}" cannot be deleted`);
    }

    return this.roles.delete(id);
  }

  listPermissions(): PermissionDefinition[] {
    return Array.from(this.permissions.values());
  }

  listRoles(): RoleDefinition[] {
    return Array.from(this.roles.values());
  }

  resolvePermissions(principal: RbacPrincipal): PermissionString[] {
    const resolved = new Set<PermissionString>(principal.directPermissions ?? []);

    for (const roleId of principal.roles) {
      const role = this.roles.get(roleId);

      if (!role) {
        continue;
      }

      for (const perm of role.permissions) {
        resolved.add(perm);
      }
    }

    return Array.from(resolved);
  }

  hasPermission(principal: RbacPrincipal | null | undefined, required: PermissionString): boolean {
    if (!principal) {
      return false;
    }

    const effective = this.resolvePermissions(principal);

    return hasPermissionMatch(effective, required);
  }
}
