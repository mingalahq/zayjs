/**
 * Names that `@zay/core` reserves for built-in commerce domains. Extensions (plugins and
 * modules) cannot register permissions, routes, or events under these names.
 *
 * `@zay/core` enforces these lists at load time and extension scaffolders use
 * `isReservedExtensionNamespace` to pick namespaces that will not be rejected, so both
 * consume this single source of truth.
 */

/** Permission key prefixes (`orders:read` -> `orders`) owned by core. */
export const RESERVED_PERMISSION_PREFIXES: readonly string[] = [
  "orders",
  "products",
  "customers",
  "inventory",
  "fulfillment",
  "settings",
  "promotions",
  "pricing",
  "carts",
  "payments",
  "rbac",
  "users",
  "webhooks",
  "audit",
  "kernel",
];

/** Domain event prefixes (`order.placed` -> `order`) owned by core. */
export const RESERVED_EVENT_PREFIXES: readonly string[] = [
  "order",
  "payment",
  "refund",
  "fulfillment",
  "cart",
  "product",
  "customer",
  "inventory",
  "promotion",
  "user",
  "invite",
  "auth",
  "store",
  "webhook",
  "zay",
];

/** First path segments (without a leading slash) core mounts under `/admin`. */
export const RESERVED_ADMIN_ROUTE_PREFIXES: readonly string[] = [
  "kernel",
  "products",
  "product-types",
  "product-tags",
  "product-categories",
  "collections",
  "categories",
  "orders",
  "draft-orders",
  "customers",
  "inventory-items",
  "reservations",
  "stock-locations",
  "regions",
  "shipping-options",
  "shipping-profiles",
  "fulfillment-sets",
  "tax-regions",
  "promotions",
  "campaigns",
  "price-lists",
  "sales-channels",
  "api-keys",
  "store",
  "rbac",
  "users",
  "invites",
  "webhooks",
  "queues",
  "outbox",
  "audit-logs",
  "uploads",
  "workflows",
  "return-reasons",
  "refund-reasons",
];

/** First path segments (without a leading slash) core mounts under `/store`. */
export const RESERVED_STORE_ROUTE_PREFIXES: readonly string[] = [
  "health",
  "products",
  "product-categories",
  "collections",
  "categories",
  "search",
  "carts",
  "orders",
  "customers",
  "regions",
  "shipping-options",
  "payment-providers",
  "webhooks",
  "store",
];

const RESERVED_EXTENSION_NAMESPACES: ReadonlySet<string> = new Set([
  ...RESERVED_PERMISSION_PREFIXES,
  ...RESERVED_ADMIN_ROUTE_PREFIXES,
  ...RESERVED_STORE_ROUTE_PREFIXES,
]);

/**
 * Returns true when `namespace` would collide with a core permission prefix or a core
 * Admin/Store route prefix if used as `<namespace>:<action>` or `/<namespace>`.
 * Event prefixes are excluded because they only matter to extensions that emit events.
 */
export function isReservedExtensionNamespace(namespace: string): boolean {
  return RESERVED_EXTENSION_NAMESPACES.has(namespace);
}
