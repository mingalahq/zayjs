import type { PermissionString } from "@zay/types";
import { hasPermissionMatch as matchGrantedPermissions } from "@zay/utils";
import { createContext, useContext, useMemo } from "react";
import type { PermissionGateProps, RbacContextValue, RbacProviderProps } from "./types.js";

export function hasPermissionMatch(
  grantedList: readonly PermissionString[],
  required: PermissionString,
): boolean {
  return matchGrantedPermissions(grantedList, required);
}

const RbacContext = createContext<RbacContextValue>({
  permissions: [],
});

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

export function useCanPermission(permission?: PermissionString): boolean {
  const { permissions } = useRbac();

  if (permission === undefined) {
    return true;
  }

  return hasPermissionMatch(permissions, permission);
}

export function PermissionGate({ permission, fallback = null, children }: PermissionGateProps) {
  const { permissions } = useRbac();
  const allowed = hasPermissionMatch(permissions, permission);

  return <>{allowed ? children : fallback}</>;
}
