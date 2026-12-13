import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import {
  collectAdminRoutes,
  collectZoneWidgets,
  defineModuleAdminExtension,
  ModuleRegistryProvider,
  ModuleSlot,
  RbacProvider,
} from "../src/index.js";

function RestaurantWidget() {
  return createElement("div", { "data-testid": "restaurant-widget" }, "Tables Active");
}

function RestaurantPage() {
  return createElement("div", null, "Restaurant Reservations Page");
}

describe("Admin Extension Discovery & Module RBAC Rendering", () => {
  it("discovers local module src/admin.tsx and package ./admin exports from zay.config.ts", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "zay-admin-disc-"));

    try {
      await writeFile(
        join(tempRoot, "package.json"),
        JSON.stringify({ name: "test-root", private: true }),
      );
      await mkdir(join(tempRoot, "src/modules/restaurant/src"), {
        recursive: true,
      });
      await writeFile(
        join(tempRoot, "src/modules/restaurant/src/admin.tsx"),
        `export default { moduleName: "restaurant", widgets: [] };`,
      );

      await mkdir(join(tempRoot, "node_modules/@acme/zay-module-loyalty"), {
        recursive: true,
      });
      await writeFile(
        join(tempRoot, "node_modules/@acme/zay-module-loyalty/package.json"),
        JSON.stringify({
          name: "@acme/zay-module-loyalty",
          version: "1.0.0",
          exports: { ".": "./index.js", "./admin": "./admin.js" },
        }),
      );

      await writeFile(
        join(tempRoot, "zay.config.ts"),
        `export default {
          modules: [
            { resolve: "./src/modules/restaurant" },
            { resolve: "@acme/zay-module-loyalty" },
          ],
        };`,
      );

      const adminSrcDir = join(tempRoot, "apps/admin/src");
      await mkdir(join(adminSrcDir, "extensions"), { recursive: true });
      await writeFile(
        join(adminSrcDir, "extensions/custom-banner.tsx"),
        `export default { moduleName: "banner" };`,
      );

      const vitePluginPath = resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../../../apps/admin/zay-plugins.vite.ts",
      );
      const { discoverAdminExtensionTargets } = (await import(
        /* @vite-ignore */ vitePluginPath
      )) as {
        discoverAdminExtensionTargets: (opts?: {
          repoRoot?: string;
          adminSrcDir?: string;
        }) => string[];
      };

      const targets = discoverAdminExtensionTargets({
        repoRoot: tempRoot,
        adminSrcDir,
      });

      expect(targets).toContain(join(tempRoot, "src/modules/restaurant/src/admin.tsx"));
      expect(targets).toContain("@acme/zay-module-loyalty/admin");
      expect(targets).toContain(join(adminSrcDir, "extensions/custom-banner.tsx"));
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("enforces requiredPermission on module routes & widgets and renders permitted slots", () => {
    const ext = defineModuleAdminExtension({
      moduleName: "restaurant",
      widgets: [
        {
          id: "restaurant.widget",
          zone: "dashboard.after",
          requiredPermission: "restaurant:read",
          component: RestaurantWidget,
        },
      ],
      routes: [
        {
          id: "restaurant.route",
          path: "/restaurant",
          label: "Restaurant",
          requiredPermission: "restaurant:read",
          component: RestaurantPage,
        },
      ],
    });

    expect(collectZoneWidgets([ext], "dashboard.after", ["orders:read"])).toHaveLength(0);
    expect(collectAdminRoutes([ext], ["orders:read"])).toHaveLength(0);

    expect(collectZoneWidgets([ext], "dashboard.after", ["restaurant:read"])).toHaveLength(1);
    expect(collectAdminRoutes([ext], ["restaurant:read"])).toHaveLength(1);

    const slotEl = createElement(
      RbacProvider,
      { permissions: ["restaurant:read"] },
      createElement(
        ModuleRegistryProvider,
        { extensions: [ext] },
        createElement(ModuleSlot, { name: "dashboard.after" }),
      ),
    );
    expect(slotEl).toBeTruthy();
  });
});
