import type { PermissionString } from "@zay/types";
import { hasPermissionMatch as matchGrantedPermissions } from "@zay/utils";
import { createContext, useContext, useMemo } from "react";
import type { PermissionGateProps, RbacContextValue, RbacProviderProps } from "./types.js";

const DEFAULT_RBAC_CONTEXT: RbacContextValue = {
  permissions: [],
};

/**
 * Evaluates whether `grantedPermissions` satisfies `requiredPermission` using
 * the canonical `@zay/utils` matcher (`*`, `<resource>:*`, or exact match).
 *
 * Client-side permission checks are for UI visibility only and never replace
 * server-side `requirePermission(...)` enforcement.
 */
export function hasPermissionMatch(
  grantedPermissions: readonly PermissionString[],
  requiredPermission: PermissionString,
): boolean {
  return matchGrantedPermissions(grantedPermissions, requiredPermission);
}

/**
 * Defaults to an empty permission list so components rendered outside
 * `RbacProvider` fail closed for permission-gated UI.
 */
const RbacContext = createContext<RbacContextValue>(DEFAULT_RBAC_CONTEXT);

export function RbacProvider({ permissions, roleLabel, children }: RbacProviderProps) {
  const value = useMemo<RbacContextValue>(
    () => ({ permissions, roleLabel }),
    [permissions, roleLabel],
  );

  return <RbacContext.Provider value={value}>{children}</RbacContext.Provider>;
}

export function useRbac(): RbacContextValue {
  return useContext(RbacContext);
}

/**
 * Returns `true` when the active session satisfies `requiredPermission`.
 *
 * Passing `undefined` intentionally returns `true` so callers can pass an
 * optional `requiredPermission` from route, widget, or navigation metadata
 * without extra branching.
 */
export function useCanPermission(requiredPermission?: PermissionString): boolean {
  const { permissions } = useRbac();

  if (requiredPermission === undefined) {
    return true;
  }

  return hasPermissionMatch(permissions, requiredPermission);
}

export function PermissionGate({ permission, fallback = null, children }: PermissionGateProps) {
  const isAllowed = useCanPermission(permission);

  if (!isAllowed) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
