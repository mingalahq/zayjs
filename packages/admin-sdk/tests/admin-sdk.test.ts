import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  collectAdminRoutes,
  collectZoneWidgets,
  defineAdminExtension,
  defineModuleAdminExtension,
  hasPermissionMatch,
  ModuleRegistryProvider,
  ModuleSlot,
  PermissionGate,
  PluginRegistryProvider,
  PluginSlot,
  type ReactAdminExtension,
  type ReactAdminWidget,
  RbacProvider,
  useAdminRoutes,
  useCanPermission,
  useRbac,
} from "../src/index.js";

const DummyWidget = () => null;
const BannerWidget = ({ zone }: { zone: string }) =>
  createElement("p", null, `Rendered in ${zone}`);

function MissingProviderProbe() {
  const rbac = useRbac();
  const canReadOrders = useCanPermission("orders:read");
  const canAccessOptional = useCanPermission(undefined);
  const routes = useAdminRoutes();

  return createElement(
    "div",
    null,
    `perms:${rbac.permissions.length};orders:${canReadOrders};optional:${canAccessOptional};routes:${routes.length}`,
  );
}

describe("@zay/admin-sdk", () => {
  it("matches exact and wildcard RBAC permissions consistently with @zay/utils", () => {
    expect(hasPermissionMatch(["*"], "orders:write")).toBe(true);
    expect(hasPermissionMatch(["orders:*"], "orders:read")).toBe(true);
    expect(hasPermissionMatch(["orders:read"], "orders:write")).toBe(false);
    expect(hasPermissionMatch(["*:read" as "orders:read"], "orders:read")).toBe(false);
    expect(hasPermissionMatch(["" as "orders:read"], "" as "orders:read")).toBe(false);
  });

  it("fails closed when rendered outside RbacProvider or PluginRegistryProvider", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(MissingProviderProbe),
        createElement(
          PermissionGate,
          {
            permission: "orders:read",
            fallback: createElement("span", null, "No Provider Fallback"),
          },
          createElement("span", null, "Hidden"),
        ),
        createElement(PluginSlot, { name: "dashboard.after" }),
      ),
    );

    expect(html).toContain("perms:0;orders:false;optional:true;routes:0");
    expect(html).toContain("No Provider Fallback");
    expect(html).not.toContain("Hidden");
    expect(html).not.toContain("data-zay-slot");
  });

  it("collects, sorts, and permission-filters zone widgets and routes", () => {
    const ext = defineAdminExtension({
      pluginName: "@acme/zay-sample",
      widgets: [
        { id: "second", zone: "order.details.after", order: 20, component: DummyWidget },
        { id: "first", zone: "order.details.after", order: 10, component: DummyWidget },
        {
          id: "restricted",
          zone: "order.details.after",
          order: 5,
          requiredPermission: "settings:manage",
          component: DummyWidget,
        },
      ],
      routes: [
        {
          id: "loyalty-route",
          path: "/loyalty",
          label: "Loyalty",
          requiredPermission: "orders:read",
          component: DummyWidget,
        },
      ],
    });

    const viewerWidgets = collectZoneWidgets([ext], "order.details.after", ["orders:read"]);
    expect(viewerWidgets.map((w) => w.id)).toEqual(["first", "second"]);

    const adminWidgets = collectZoneWidgets([ext], "order.details.after", ["*"]);
    expect(adminWidgets.map((w) => w.id)).toEqual(["restricted", "first", "second"]);

    const routes = collectAdminRoutes([ext], ["orders:read"]);
    expect(routes.map((r) => r.path)).toEqual(["/loyalty"]);

    // Omitting grantedPermissions fails closed for restricted widgets/routes
    expect(collectZoneWidgets([ext], "order.details.after").map((w) => w.id)).toEqual([
      "first",
      "second",
    ]);
    expect(collectAdminRoutes([ext])).toEqual([]);
  });

  it("sorts widgets deterministically with default order 100 and guards non-finite orders", () => {
    const ext = defineAdminExtension({
      moduleName: "sorting",
      widgets: [
        { id: "default-a", zone: "dashboard.after", component: DummyWidget },
        { id: "nan-order", zone: "dashboard.after", order: Number.NaN, component: DummyWidget },
        { id: "after", zone: "dashboard.after", order: 150, component: DummyWidget },
        { id: "default-b", zone: "dashboard.after", component: DummyWidget },
        { id: "before", zone: "dashboard.after", order: 10, component: DummyWidget },
      ],
    });

    const widgets = collectZoneWidgets([ext], "dashboard.after");
    expect(widgets.map((w) => w.id)).toEqual([
      "before",
      "default-a",
      "nan-order",
      "default-b",
      "after",
    ]);
  });

  it("deduplicates authorized widgets by id and routes by normalized path across extensions", () => {
    const extA = defineAdminExtension({
      pluginName: "@acme/ext-a",
      widgets: [
        { id: "shared-widget", zone: "dashboard.after", order: 10, component: DummyWidget },
      ],
      routes: [{ id: "r1", path: "/Shared//", label: "First", component: DummyWidget }],
    });
    const extB = defineAdminExtension({
      pluginName: "@acme/ext-b",
      widgets: [{ id: "shared-widget", zone: "dashboard.after", order: 5, component: DummyWidget }],
      routes: [{ id: "r2", path: "shared/", label: "Second", component: DummyWidget }],
    });

    const widgets = collectZoneWidgets([extA, extB], "dashboard.after");
    expect(widgets).toHaveLength(1);
    expect(widgets[0]?.order).toBe(10);

    const routes = collectAdminRoutes([extA, extB]);
    expect(routes).toHaveLength(1);
    expect(routes[0]?.label).toBe("First");

    // Dynamic-segment equivalence deduplication (/loyalty/:id vs /loyalty/:slug) while preserving distinct nested routes
    const dynExt = defineAdminExtension({
      moduleName: "dynamic-routes",
      routes: [
        { id: "d1", path: "/loyalty", label: "Index", component: DummyWidget },
        { id: "d2", path: "/loyalty/tiers", label: "Tiers", component: DummyWidget },
        { id: "d3", path: "/loyalty/:id", label: "By ID", component: DummyWidget },
        { id: "d4", path: "/loyalty/:slug", label: "By Slug", component: DummyWidget },
      ],
    });
    const dynRoutes = collectAdminRoutes([dynExt]);
    expect(dynRoutes.map((r) => r.path)).toEqual(["/loyalty", "/loyalty/tiers", "/loyalty/:id"]);
  });

  it("does not allow unauthorized registrations to block subsequent authorized duplicates", () => {
    const restrictedExt = defineAdminExtension({
      pluginName: "@acme/restricted",
      widgets: [
        {
          id: "shared-banner",
          zone: "dashboard.after",
          order: 1,
          requiredPermission: "settings:manage",
          component: DummyWidget,
        },
      ],
      routes: [
        {
          id: "restricted-route",
          path: "/loyalty",
          label: "Admin Loyalty",
          requiredPermission: "settings:manage",
          component: DummyWidget,
        },
      ],
    });
    const publicExt = defineAdminExtension({
      pluginName: "@acme/public",
      widgets: [
        {
          id: "shared-banner",
          zone: "dashboard.after",
          order: 20,
          requiredPermission: "orders:read",
          component: BannerWidget,
        },
      ],
      routes: [
        {
          id: "public-route",
          path: "/loyalty",
          label: "Staff Loyalty",
          requiredPermission: "orders:read",
          component: DummyWidget,
        },
      ],
    });

    const viewerWidgets = collectZoneWidgets([restrictedExt, publicExt], "dashboard.after", [
      "orders:read",
    ]);
    expect(viewerWidgets).toHaveLength(1);
    expect(viewerWidgets[0]?.order).toBe(20);

    const viewerRoutes = collectAdminRoutes([restrictedExt, publicExt], ["orders:read"]);
    expect(viewerRoutes).toHaveLength(1);
    expect(viewerRoutes[0]?.label).toBe("Staff Loyalty");

    // Super admin sees the first authorized registration
    const adminRoutes = collectAdminRoutes([restrictedExt, publicExt], ["*"]);
    expect(adminRoutes).toHaveLength(1);
    expect(adminRoutes[0]?.label).toBe("Admin Loyalty");
  });

  it("rejects reserved core admin paths, nested core paths, and invalid route paths", () => {
    const ext = defineAdminExtension({
      moduleName: "route-guard",
      routes: [
        { id: "r-root", path: "/", label: "Root", component: DummyWidget },
        { id: "r-orders", path: "/orders", label: "Orders", component: DummyWidget },
        { id: "r-nested", path: "/orders/custom", label: "Nested Orders", component: DummyWidget },
        { id: "r-onboard", path: "/onboarding", label: "Onboarding", component: DummyWidget },
        { id: "r-forgot", path: "/forgot-password", label: "Forgot", component: DummyWidget },
        { id: "r-reset", path: "/reset-password/token", label: "Reset", component: DummyWidget },
        { id: "r-empty", path: "   ", label: "Empty", component: DummyWidget },
        { id: "r-query", path: "/loyalty?tab=1", label: "Query", component: DummyWidget },
        { id: "r-hash", path: "/loyalty#top", label: "Hash", component: DummyWidget },
        { id: "r-space", path: "/my loyalty", label: "Space", component: DummyWidget },
        { id: "r-dotdot", path: "/loyalty/../orders", label: "Traversal", component: DummyWidget },
        { id: "r-valid", path: "/loyalty/:memberId", label: "Valid", component: DummyWidget },
      ],
    });

    const routes = collectAdminRoutes([ext], ["*"]);
    expect(routes.map((r) => r.path)).toEqual(["/loyalty/:memberId"]);
  });

  it("supports readonly extensions and typed widget context contracts", () => {
    const typedWidget: ReactAdminWidget<{ orderId: string }> = {
      id: "typed.widget",
      zone: "order.details.after",
      component: ({ context }) => createElement("span", null, context?.orderId ?? ""),
    };

    const readonlyExtensions: readonly ReactAdminExtension[] = [
      defineModuleAdminExtension({
        moduleName: "typed-ext",
        widgets: [{ id: "readonly.banner", zone: "dashboard.after", component: BannerWidget }],
        routes: [
          { id: "readonly.route", path: "/readonly", label: "Readonly", component: DummyWidget },
        ],
      }),
    ];

    expect(typedWidget.id).toBe("typed.widget");

    const html = renderToStaticMarkup(
      createElement(
        PluginRegistryProvider,
        { extensions: readonlyExtensions },
        createElement(PluginSlot<{ orderId: string }>, {
          name: "dashboard.after",
          context: { orderId: "ord_123" },
        }),
      ),
    );

    expect(html).toContain("Rendered in dashboard.after");
  });

  it("renders PermissionGate and ModuleSlot respecting granted RBAC permissions", () => {
    const extension = defineAdminExtension({
      moduleName: "loyalty",
      widgets: [
        {
          id: "loyalty.banner",
          zone: "dashboard.after",
          requiredPermission: "loyalty:read",
          component: BannerWidget,
        },
      ],
    });

    const deniedHtml = renderToStaticMarkup(
      createElement(
        RbacProvider,
        { permissions: ["orders:read"] },
        createElement(
          PermissionGate,
          {
            permission: "loyalty:read",
            fallback: createElement("span", null, "Access Denied"),
          },
          createElement("span", null, "Secret"),
        ),
        createElement(
          ModuleRegistryProvider,
          { extensions: [extension] },
          createElement(ModuleSlot, { name: "dashboard.after" }),
        ),
      ),
    );

    expect(deniedHtml).toContain("Access Denied");
    expect(deniedHtml).not.toContain("Secret");
    expect(deniedHtml).not.toContain("Rendered in dashboard.after");

    const allowedHtml = renderToStaticMarkup(
      createElement(
        RbacProvider,
        { permissions: ["loyalty:*"] },
        createElement(
          PermissionGate,
          { permission: "loyalty:read" },
          createElement("span", null, "Allowed Content"),
        ),
        createElement(
          ModuleRegistryProvider,
          { extensions: [extension] },
          createElement(ModuleSlot, { name: "dashboard.after" }),
        ),
      ),
    );

    expect(allowedHtml).toContain("Allowed Content");
    expect(allowedHtml).toContain('data-zay-slot="dashboard.after"');
    expect(allowedHtml).toContain("Rendered in dashboard.after");

    // Empty permission string fails closed even on PermissionGate
    const emptyPermHtml = renderToStaticMarkup(
      createElement(
        RbacProvider,
        { permissions: [] },
        createElement(
          PermissionGate,
          {
            permission: "" as "orders:read",
            fallback: createElement("span", null, "Denied Empty"),
          },
          createElement("span", null, "Leaked"),
        ),
      ),
    );
    expect(emptyPermHtml).toContain("Denied Empty");
    expect(emptyPermHtml).not.toContain("Leaked");
  });
});
