import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  collectAdminRoutes,
  collectZoneWidgets,
  defineAdminExtension,
  hasPermissionMatch,
  ModuleRegistryProvider,
  ModuleSlot,
  PermissionGate,
  RbacProvider,
} from "../src/index.js";

const DummyWidget = () => null;
const BannerWidget = ({ zone }: { zone: string }) =>
  createElement("p", null, `Rendered in ${zone}`);

describe("@zay/admin-sdk", () => {
  it("matches exact and wildcard RBAC permissions consistently with @zay/utils", () => {
    expect(hasPermissionMatch(["*"], "orders:write")).toBe(true);
    expect(hasPermissionMatch(["orders:*"], "orders:read")).toBe(true);
    expect(hasPermissionMatch(["orders:read"], "orders:write")).toBe(false);
    expect(hasPermissionMatch(["*:read" as "orders:read"], "orders:read")).toBe(false);
    expect(hasPermissionMatch(["" as "orders:read"], "" as "orders:read")).toBe(false);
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

  it("deduplicates widgets by id and routes by normalized path across extensions", () => {
    const extA = defineAdminExtension({
      pluginName: "@acme/ext-a",
      widgets: [
        { id: "shared-widget", zone: "dashboard.after", order: 10, component: DummyWidget },
      ],
      routes: [{ id: "r1", path: "/shared", label: "First", component: DummyWidget }],
    });
    const extB = defineAdminExtension({
      pluginName: "@acme/ext-b",
      widgets: [{ id: "shared-widget", zone: "dashboard.after", order: 5, component: DummyWidget }],
      routes: [{ id: "r2", path: "/shared/", label: "Second", component: DummyWidget }],
    });

    const widgets = collectZoneWidgets([extA, extB], "dashboard.after");
    expect(widgets).toHaveLength(1);
    expect(widgets[0]?.order).toBe(10);

    const routes = collectAdminRoutes([extA, extB]);
    expect(routes).toHaveLength(1);
    expect(routes[0]?.label).toBe("First");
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
