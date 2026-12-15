import type {
  AdminExtension,
  AdminRouteDefinition,
  AdminWidgetDefinition,
  AdminWidgetProps,
  AdminZoneName,
  PermissionString,
} from "@zay/types";
import type { ComponentType, ReactNode } from "react";

export interface RbacContextValue {
  permissions: readonly PermissionString[];
  roleLabel?: string;
}

export interface RbacProviderProps {
  permissions: readonly PermissionString[];
  roleLabel?: string;
  children?: ReactNode;
}

export interface PermissionGateProps {
  permission: PermissionString;
  fallback?: ReactNode;
  children?: ReactNode;
}

export type ReactAdminWidget = AdminWidgetDefinition<ComponentType<AdminWidgetProps>>;
export type ReactAdminRoute = AdminRouteDefinition<ComponentType>;
export type ReactAdminExtension = Omit<
  AdminExtension<ComponentType<AdminWidgetProps>>,
  "routes"
> & {
  routes?: ReactAdminRoute[];
};
export type ReactModuleAdminExtension = ReactAdminExtension;

export interface PluginRegistryContextValue {
  extensions: ReactAdminExtension[];
}

export interface PluginRegistryProviderProps {
  extensions: ReactAdminExtension[];
  children?: ReactNode;
}

export interface PluginSlotProps {
  name: AdminZoneName;
  context?: Record<string, unknown>;
  className?: string;
}
