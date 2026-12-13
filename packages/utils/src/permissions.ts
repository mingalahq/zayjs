/**
 * Canonical wildcard-capable RBAC permission matcher shared across
 * `@zay/core` (server middleware) and `@zay/admin-sdk` (client UI gates).
 *
 * Supported patterns:
 * - `"*"` matches every permission
 * - `"<resource>:*"` matches any action on `<resource>` (e.g. `"products:*"` matches `"products:read"`)
 * - Exact match (e.g. `"orders:write"`)
 */
export function matchPermission(granted: string, required: string): boolean {
  if (!granted || !required) {
    return false;
  }

  if (granted === "*" || granted === required) {
    return true;
  }

  if (granted.endsWith(":*") && granted.length > 2) {
    const prefix = granted.slice(0, -1); // keeps trailing ":"
    return required.startsWith(prefix) && required.length > prefix.length;
  }

  return false;
}

/**
 * Returns `true` when at least one granted permission matches `required`.
 */
export function hasPermissionMatch(granted: readonly string[], required: string): boolean {
  return granted.some((perm) => matchPermission(perm, required));
}
