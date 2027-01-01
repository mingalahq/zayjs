import type { AdminZoneName, PermissionString } from "@zay/types";
import {
  Component,
  createContext,
  type ErrorInfo,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import { hasPermissionMatch, useRbac } from "./rbac.js";
import type {
  PluginRegistryContextValue,
  PluginRegistryProviderProps,
  PluginSlotProps,
  ReactAdminExtension,
  ReactAdminRoute,
  ReactAdminWidget,
} from "./types.js";

interface WidgetBoundaryProps {
  widgetId: string;
  zone: AdminZoneName;
  resetKey?: unknown;
  children: ReactNode;
}

interface WidgetBoundaryState {
  hasError: boolean;
}

const DEFAULT_WIDGET_ORDER = 100;

const DEFAULT_REGISTRY_CONTEXT: PluginRegistryContextValue = {
  extensions: [],
};

const RESERVED_CORE_ADMIN_PATHS = new Set<string>([
  "/",
  "/login",
  "/setup",
  "/invite",
  "/forgot-password",
  "/reset-password",
  "/onboarding",
  "/orders",
  "/draft-orders",
  "/products",
  "/inventory",
  "/customers",
  "/promotions",
  "/price-lists",
  "/settings",
]);

export function defineAdminExtension(extension: ReactAdminExtension): ReactAdminExtension {
  return extension;
}

function normalizeAdminRoutePath(rawPath: string): string | null {
  const trimmed = rawPath.trim();

  if (
    trimmed.length === 0 ||
    trimmed.includes("?") ||
    trimmed.includes("#") ||
    /\s/.test(trimmed)
  ) {
    return null;
  }

  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const collapsed = withLeadingSlash.replace(/\/{2,}/g, "/");
  const withoutTrailingSlash = collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed;
  const segments = withoutTrailingSlash.split("/").slice(1);

  if (segments.some((segment) => segment === "." || segment === "..")) {
    return null;
  }

  return withoutTrailingSlash.toLowerCase();
}

function isReservedCoreAdminPath(normalizedPath: string): boolean {
  for (const reserved of RESERVED_CORE_ADMIN_PATHS) {
    if (normalizedPath === reserved) {
      return true;
    }

    if (reserved !== "/" && normalizedPath.startsWith(`${reserved}/`)) {
      return true;
    }
  }

  return false;
}

function resolveWidgetOrder(order?: number): number {
  if (typeof order === "number" && Number.isFinite(order)) {
    return order;
  }

  return DEFAULT_WIDGET_ORDER;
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
      if (widget.zone !== zone) {
        continue;
      }

      if (
        widget.requiredPermission &&
        !hasPermissionMatch(grantedPermissions, widget.requiredPermission)
      ) {
        continue;
      }

      if (seenIds.has(widget.id)) {
        continue;
      }

      seenIds.add(widget.id);
      widgets.push(widget);
    }
  }

  return widgets.sort((a, b) => resolveWidgetOrder(a.order) - resolveWidgetOrder(b.order));
}

function toRouteCollisionKey(normalizedPath: string): string {
  return normalizedPath
    .split("/")
    .map((segment) => (segment.startsWith(":") ? ":*" : segment))
    .join("/");
}

export function collectAdminRoutes(
  extensions: readonly ReactAdminExtension[],
  grantedPermissions: readonly PermissionString[] = [],
): ReactAdminRoute[] {
  const routes: ReactAdminRoute[] = [];
  const seenRouteKeys = new Set<string>();

  for (const extension of extensions) {
    for (const route of extension.routes ?? []) {
      const normalizedPath = normalizeAdminRoutePath(route.path);

      if (normalizedPath === null || isReservedCoreAdminPath(normalizedPath)) {
        continue;
      }

      if (
        route.requiredPermission &&
        !hasPermissionMatch(grantedPermissions, route.requiredPermission)
      ) {
        continue;
      }

      const collisionKey = toRouteCollisionKey(normalizedPath);

      if (seenRouteKeys.has(collisionKey)) {
        continue;
      }

      seenRouteKeys.add(collisionKey);
      routes.push(route);
    }
  }

  return routes;
}

const PluginRegistryContext = createContext<PluginRegistryContextValue>(DEFAULT_REGISTRY_CONTEXT);

export function PluginRegistryProvider({ extensions, children }: PluginRegistryProviderProps) {
  const value = useMemo<PluginRegistryContextValue>(() => ({ extensions }), [extensions]);

  return <PluginRegistryContext.Provider value={value}>{children}</PluginRegistryContext.Provider>;
}

export function useAdminRoutes(): ReactAdminRoute[] {
  const { extensions } = useContext(PluginRegistryContext);
  const { permissions } = useRbac();

  return useMemo(() => collectAdminRoutes(extensions, permissions), [extensions, permissions]);
}

class WidgetBoundary extends Component<WidgetBoundaryProps, WidgetBoundaryState> {
  constructor(props: WidgetBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): WidgetBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: WidgetBoundaryProps): void {
    const hasResetTriggerChanged =
      prevProps.widgetId !== this.props.widgetId ||
      prevProps.zone !== this.props.zone ||
      prevProps.resetKey !== this.props.resetKey;

    if (this.state.hasError && hasResetTriggerChanged) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[zay:admin-sdk] Widget "${this.props.widgetId}" crashed:`, error, info);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          aria-live="polite"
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
            aria-label={`Retry widget ${this.props.widgetId}`}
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

export function PluginSlot<TContext = Record<string, unknown>>({
  name,
  context,
  resetKey,
  className,
}: PluginSlotProps<TContext>) {
  const { extensions } = useContext(PluginRegistryContext);
  const { permissions } = useRbac();

  const widgets = useMemo(
    () => collectZoneWidgets(extensions, name, permissions),
    [extensions, name, permissions],
  );

  if (widgets.length === 0) {
    return null;
  }

  const widgetContext = context as Record<string, unknown> | undefined;
  const effectiveResetKey = resetKey !== undefined ? resetKey : context;

  return (
    <div data-zay-slot={name} className={className}>
      {widgets.map((widget) => {
        const WidgetComponent = widget.component;

        return (
          <WidgetBoundary
            key={widget.id}
            widgetId={widget.id}
            zone={name}
            resetKey={effectiveResetKey}
          >
            <WidgetComponent zone={name} context={widgetContext} />
          </WidgetBoundary>
        );
      })}
    </div>
  );
}

export const defineModuleAdminExtension = defineAdminExtension;

export const ModuleRegistryProvider = PluginRegistryProvider;

export const ModuleSlot = PluginSlot;
