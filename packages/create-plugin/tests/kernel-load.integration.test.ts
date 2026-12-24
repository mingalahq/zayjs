import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createZayKernel } from "@zay/core";
import type { ZayDbClient } from "@zay/db";
import type { ZayPlugin } from "@zay/types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMigratedPgliteClient } from "./helpers/pglite-db.js";
import { scaffoldAndBuildPlugin } from "./helpers/scaffold-and-build.js";

// Vitest externalizes files under node_modules and loads them with Node's native ESM loader,
// which is how a published plugin is loaded. Generated plugins therefore live under
// node_modules/.cache instead of the OS temp directory (outside the Vitest project root).
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE_DIR = join(PACKAGE_ROOT, "node_modules/.cache");

type PluginFactory = (options?: { enabled?: boolean }) => ZayPlugin;

async function loadBuiltPlugin(pluginDir: string): Promise<ZayPlugin> {
  const loaded = (await import(pathToFileURL(join(pluginDir, "dist/index.js")).href)) as {
    default: PluginFactory;
  };

  return loaded.default();
}

describe("generated plugins in a real createZayKernel", () => {
  let workDir: string;
  let acmePlugin: ZayPlugin;
  let betaPlugin: ZayPlugin;
  let dbClient: ZayDbClient<Record<string, unknown>>;

  beforeAll(async () => {
    await mkdir(CACHE_DIR, { recursive: true });
    workDir = await mkdtemp(join(CACHE_DIR, "zay-plugin-kernel-"));

    const acmeDir = await scaffoldAndBuildPlugin("@acme/zay-plugin-2fa", join(workDir, "acme"));
    const betaDir = await scaffoldAndBuildPlugin("@beta/zay-plugin-2fa", join(workDir, "beta"));

    acmePlugin = await loadBuiltPlugin(acmeDir);
    betaPlugin = await loadBuiltPlugin(betaDir);
    dbClient = await createMigratedPgliteClient();
  }, 120_000);

  afterAll(async () => {
    await dbClient?.close();
    await rm(workDir, { recursive: true, force: true });
  });

  it("loads same-slug plugins from different scopes side by side and enforces RBAC", async () => {
    const kernel = await createZayKernel(
      { plugins: [acmePlugin, betaPlugin] },
      {
        dbClient,
        silentNotifications: true,
        authMiddleware: async (c, next) => {
          const role = c.req.header("x-zay-role");
          c.set("principal", role ? { id: "usr_test", roles: [role] } : null);
          await next();
        },
      },
    );

    try {
      expect(kernel.plugins.map((plugin) => plugin.name).sort()).toEqual([
        "@acme/zay-plugin-2fa",
        "@beta/zay-plugin-2fa",
      ]);

      const permissionKeys = kernel.rbac.listPermissions().map((permission) => permission.key);
      expect(permissionKeys).toContain("acme-2fa:read");
      expect(permissionKeys).toContain("beta-2fa:read");

      const acmePing = await kernel.app.request("/store/acme-2fa/ping");
      expect(acmePing.status).toBe(200);
      expect(await acmePing.json()).toEqual({
        data: { plugin: "@acme/zay-plugin-2fa", ok: true },
      });

      const betaPing = await kernel.app.request("/store/beta-2fa/ping");
      expect(betaPing.status).toBe(200);
      expect(await betaPing.json()).toEqual({
        data: { plugin: "@beta/zay-plugin-2fa", ok: true },
      });

      expect((await kernel.app.request("/admin/acme-2fa/status")).status).toBe(401);
      expect(
        (
          await kernel.app.request("/admin/acme-2fa/status", {
            headers: { "x-zay-role": "viewer" },
          })
        ).status,
      ).toBe(403);

      const adminResponse = await kernel.app.request("/admin/acme-2fa/status", {
        headers: { "x-zay-role": "super_admin" },
      });
      expect(adminResponse.status).toBe(200);
      expect(await adminResponse.json()).toEqual({
        data: { plugin: "@acme/zay-plugin-2fa", status: "active" },
      });
    } finally {
      await kernel.shutdown();
    }
  });

  it("rejects the same package registered twice instead of silently shadowing routes", async () => {
    await expect(
      createZayKernel(
        { plugins: [acmePlugin, acmePlugin] },
        { dbClient, silentNotifications: true },
      ),
    ).rejects.toThrow(/Duplicate Zay plugin/);
  });
});
