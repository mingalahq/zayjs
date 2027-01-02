import type { PermissionString } from "@zay/types";
import { hasPermissionMatch as matchGrantedPermissions } from "@zay/utils";
import { createContext, type ReactNode, useContext, useMemo } from "react";

export interface RbacContextValue {
  permissions: readonly PermissionString[];
  roleLabel?: string;
}

export interface RbacProviderProps {
  permissions: readonly PermissionString[];
  roleLabel?: string;
  children: ReactNode;
}

export interface PermissionGateProps {
  permission: PermissionString;
  fallback?: ReactNode;
  children: ReactNode;
}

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
