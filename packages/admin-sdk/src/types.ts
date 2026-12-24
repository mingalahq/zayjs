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

export type ReactAdminWidget<TContext = Record<string, unknown>> = AdminWidgetDefinition<
  ComponentType<AdminWidgetProps<TContext>>
>;

export type ReactAdminRoute = AdminRouteDefinition<ComponentType>;

export type ReactAdminExtension = Omit<
  AdminExtension<ComponentType<AdminWidgetProps>>,
  "widgets" | "routes"
> & {
  widgets?: readonly ReactAdminWidget[];
  routes?: readonly ReactAdminRoute[];
};

export type ReactModuleAdminExtension = ReactAdminExtension;

export interface PluginRegistryContextValue {
  extensions: readonly ReactAdminExtension[];
}

export interface PluginRegistryProviderProps {
  extensions: readonly ReactAdminExtension[];
  children?: ReactNode;
}

export interface PluginSlotProps<TContext = Record<string, unknown>> {
  name: AdminZoneName;
  context?: TContext;
  /** Optional explicit reset key for widget error boundaries (defaults to `context` when omitted). */
  resetKey?: unknown;
  className?: string;
}
