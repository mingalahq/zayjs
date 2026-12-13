import type {
  AdminExtension,
  AdminRouteDefinition,
  AdminWidgetDefinition,
  AdminWidgetProps,
  AdminZoneName,
  PermissionString,
} from "@zay/types";
import {
  Component,
  type ComponentType,
  createContext,
  type ErrorInfo,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import { hasPermissionMatch, useRbac } from "./rbac.js";

export type ReactAdminWidget = AdminWidgetDefinition<ComponentType<AdminWidgetProps>>;
export type ReactAdminRoute = AdminRouteDefinition<ComponentType>;
export type ReactAdminExtension = Omit<
  AdminExtension<ComponentType<AdminWidgetProps>>,
  "routes"
> & {
  routes?: ReactAdminRoute[];
};

export function defineAdminExtension(extension: ReactAdminExtension): ReactAdminExtension {
  return extension;
}

function normalizeAdminRoutePath(path: string): string {
  const trimmed = path.trim().replace(/\/+$/, "");

  if (trimmed.length === 0) {
    return "/";
  }

  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;

  return withLeadingSlash.toLowerCase();
}

export function collectZoneWidgets(
  extensions: readonly ReactAdminExtension[],
  zone: AdminZoneName,
  grantedPermissions: readonly PermissionString[] = [],
): ReactAdminWidget[] {
  const widgets: ReactAdminWidget[] = [];
  const seenIds = new Set<string>();

  for (const extension of extensions) {
    for (const widget of extension.widgets ?? []) {
      if (widget.zone !== zone || seenIds.has(widget.id)) {
        continue;
      }

      seenIds.add(widget.id);

      if (
        widget.requiredPermission &&
        !hasPermissionMatch(grantedPermissions, widget.requiredPermission)
      ) {
        continue;
      }

      widgets.push(widget);
    }
  }

  return widgets.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function collectAdminRoutes(
  extensions: readonly ReactAdminExtension[],
  grantedPermissions: readonly PermissionString[] = [],
): ReactAdminRoute[] {
  const routes: ReactAdminRoute[] = [];
  const seenPaths = new Set<string>();

  for (const extension of extensions) {
    for (const route of extension.routes ?? []) {
      const normalizedPath = normalizeAdminRoutePath(route.path);

      if (seenPaths.has(normalizedPath)) {
        continue;
      }

      seenPaths.add(normalizedPath);

      if (
        route.requiredPermission &&
        !hasPermissionMatch(grantedPermissions, route.requiredPermission)
      ) {
        continue;
      }

      routes.push(route);
    }
  }

  return routes;
}

export interface PluginRegistryContextValue {
  extensions: ReactAdminExtension[];
}

const PluginRegistryContext = createContext<PluginRegistryContextValue>({
  extensions: [],
});

export interface PluginRegistryProviderProps {
  extensions: ReactAdminExtension[];
  children?: ReactNode;
}

export function PluginRegistryProvider({ extensions, children }: PluginRegistryProviderProps) {
  const value = useMemo(() => ({ extensions }), [extensions]);
  return <PluginRegistryContext.Provider value={value}>{children}</PluginRegistryContext.Provider>;
}

export function useAdminRoutes(): ReactAdminRoute[] {
  const { extensions } = useContext(PluginRegistryContext);
  const { permissions } = useRbac();

  return useMemo(() => collectAdminRoutes(extensions, permissions), [extensions, permissions]);
}

class WidgetBoundary extends Component<
  { widgetId: string; resetKey?: unknown; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { widgetId: string; resetKey?: unknown; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: {
    widgetId: string;
    resetKey?: unknown;
    children: ReactNode;
  }): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[zay:admin-sdk] Widget "${this.props.widgetId}" crashed:`, error, info);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            padding: "0.75rem 1rem",
            borderRadius: "0.5rem",
            background: "var(--zay-danger-bg, #fef2f2)",
            color: "var(--zay-danger-fg, #991b1b)",
            fontSize: "0.875rem",
          }}
        >
          <span>Widget &ldquo;{this.props.widgetId}&rdquo; failed to render.</span>
          <button
            type="button"
            onClick={this.handleReset}
            style={{
              padding: "0.25rem 0.625rem",
              borderRadius: "0.375rem",
              background: "transparent",
              color: "inherit",
              border: "1px solid currentColor",
              fontSize: "0.75rem",
              cursor: "pointer",
            }}
          >
            Retry
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export interface PluginSlotProps {
  name: AdminZoneName;
  context?: Record<string, unknown>;
  className?: string;
}

export function PluginSlot({ name, context, className }: PluginSlotProps) {
  const { extensions } = useContext(PluginRegistryContext);
  const { permissions } = useRbac();

  const widgets = useMemo(
    () => collectZoneWidgets(extensions, name, permissions),
    [extensions, name, permissions],
  );

  if (widgets.length === 0) {
    return null;
  }

  return (
    <div data-zay-slot={name} className={className}>
      {widgets.map((widget) => {
        const WidgetComponent = widget.component;
        return (
          <WidgetBoundary key={widget.id} widgetId={widget.id} resetKey={context}>
            <WidgetComponent zone={name} context={context} />
          </WidgetBoundary>
        );
      })}
    </div>
  );
}

export type ReactModuleAdminExtension = ReactAdminExtension;
export const defineModuleAdminExtension = defineAdminExtension;
export const ModuleRegistryProvider = PluginRegistryProvider;
export const ModuleSlot = PluginSlot;
