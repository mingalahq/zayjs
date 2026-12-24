import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { satisfiesSemverRange } from "@zay/utils";
import { afterEach, describe, expect, it } from "vitest";
import {
  createPlugin,
  InvalidPluginArgumentsError,
  NonEmptyTargetDirectoryError,
  parsePluginArgs,
  runPluginCli,
  toCamel,
  toPascal,
  toSlug,
} from "../src/runner.js";
import {
  derivePluginNamespace,
  FRAMEWORK_VERSION_RANGE,
  renderPluginFiles,
} from "../src/templates.js";
import { scaffoldAndBuildPlugin } from "./helpers/scaffold-and-build.js";

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKSPACE_ROOT = resolve(PACKAGE_ROOT, "../..");
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "zay-plugin-"));
  tempDirs.push(dir);

  return dir;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("create-zay-plugin templates", () => {
  it("renders all required plugin files with valid JSON manifests and consistent dependency versions", () => {
    const files = renderPluginFiles({
      packageName: "@acme/zay-plugin-stripe",
      slug: "stripe",
      camelName: "stripe",
    });

    expect(Object.keys(files).sort()).toEqual([
      "AGENTS.md",
      "package.json",
      "src/admin.tsx",
      "src/index.ts",
      "tests/stripe.test.ts",
      "tsconfig.json",
      "tsup.config.ts",
    ]);

    expect(files["package.json"].endsWith("\n")).toBe(true);
    expect(files["tsconfig.json"].endsWith("\n")).toBe(true);

    const pkg = JSON.parse(files["package.json"]);
    expect(pkg.name).toBe("@acme/zay-plugin-stripe");
    expect(pkg.exports["."]).toEqual({
      types: "./dist/index.d.ts",
      import: "./dist/index.js",
      default: "./dist/index.js",
    });
    expect(pkg.exports["./admin"]).toEqual({
      types: "./dist/admin.d.ts",
      import: "./dist/admin.js",
      default: "./dist/admin.js",
    });

    // Peer and dev dependencies stay strictly aligned to the same validated ranges
    expect(pkg.peerDependencies["@zay/types"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.peerDependencies["@zay/module-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.peerDependencies["@zay/admin-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.devDependencies["@zay/types"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.devDependencies["@zay/module-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.devDependencies["@zay/admin-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.peerDependencies.hono).toBe(pkg.devDependencies.hono);
    expect(pkg.peerDependencies.react).toBe(pkg.devDependencies.react);
    expect(pkg.peerDependencies["@zay/core"]).toBeUndefined();
    expect(pkg.peerDependencies["@zay/db"]).toBeUndefined();

    const tsconfig = JSON.parse(files["tsconfig.json"]);
    expect(tsconfig.compilerOptions.strict).toBe(true);
    expect(tsconfig.include).toEqual(["src"]);
  });

  it("ships the React and Node type packages needed to compile the admin entry", () => {
    const files = renderPluginFiles({
      packageName: "zay-plugin-s3",
      slug: "s3",
      camelName: "s3",
    });

    const pkg = JSON.parse(files["package.json"]);
    expect(pkg.devDependencies["@types/react"]).toBeDefined();
    expect(pkg.devDependencies["@types/react-dom"]).toBeDefined();
    expect(pkg.devDependencies["@types/node"]).toBeDefined();
    expect(pkg.devDependencies["@zay/types"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.devDependencies["@zay/module-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.devDependencies["@zay/admin-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.devDependencies.hono).toBeDefined();
    expect(pkg.devDependencies.vitest).toBeDefined();

    const tsconfig = JSON.parse(files["tsconfig.json"]);
    expect(tsconfig.compilerOptions.lib).toContain("DOM");
  });

  it("embeds RBAC permission keys, routes, synced core compatibility, and public config", () => {
    const files = renderPluginFiles({
      packageName: "zay-plugin-gift-card",
      slug: "gift-card",
      camelName: "giftCard",
    });

    expect(files["src/index.ts"]).toContain("export interface GiftCardOptions");
    expect(files["src/index.ts"]).toContain("export function giftCardPlugin");
    expect(files["src/index.ts"]).toContain('key: "gift-card:read"');
    expect(files["src/index.ts"]).toContain('module: "zay-plugin-gift-card"');
    expect(files["src/index.ts"]).toContain('ctx.mountStoreRouter("/gift-card", storeRouter)');
    expect(files["src/index.ts"]).toContain('requireModulePermission(ctx.rbac, "gift-card:read")');
    expect(files["src/index.ts"]).toContain(
      `compatibility: { core: "${FRAMEWORK_VERSION_RANGE}" }`,
    );
    expect(files["src/index.ts"]).toContain("export default giftCardPlugin;");
    expect(files["src/index.ts"]).toContain("teardown()");
    expect(files["src/admin.tsx"].startsWith('"use client";')).toBe(true);
    expect(files["src/index.ts"]).toContain('ctx.registerPublicConfig("gift-card"');
    expect(files["src/admin.tsx"]).toContain('id: "gift-card-order-widget"');
    expect(files["src/admin.tsx"]).toContain('requiredPermission: "gift-card:read"');
    expect(files["src/admin.tsx"]).toContain("var(--zay-fg-muted");
    expect(files["AGENTS.md"]).toContain("zay-plugin-gift-card Plugin Guide");
    expect(files["AGENTS.md"]).toContain("pnpm test");
  });

  it("isolates runtime namespaces across differently scoped packages sharing the same slug", () => {
    const acme = renderPluginFiles({
      packageName: "@acme/zay-plugin-stripe",
      slug: "stripe",
      camelName: "stripe",
    });
    const beta = renderPluginFiles({
      packageName: "@beta/zay-plugin-stripe",
      slug: "stripe",
      camelName: "stripe",
    });
    const unscoped = renderPluginFiles({
      packageName: "zay-plugin-stripe",
      slug: "stripe",
      camelName: "stripe",
    });

    expect(acme["src/index.ts"]).toContain('name: "@acme/zay-plugin-stripe"');
    expect(acme["src/index.ts"]).toContain('capabilities: ["acme-stripe"]');
    expect(acme["src/index.ts"]).toContain('key: "acme-stripe:read"');
    expect(acme["src/index.ts"]).toContain('ctx.registerPublicConfig("acme-stripe"');
    expect(acme["src/index.ts"]).toContain('ctx.mountStoreRouter("/acme-stripe", storeRouter)');
    expect(acme["src/index.ts"]).toContain('ctx.mountAdminRouter("/acme-stripe", adminRouter)');
    expect(acme["src/admin.tsx"]).toContain('id: "acme-stripe-order-widget"');
    expect(acme["src/admin.tsx"]).toContain('requiredPermission: "acme-stripe:read"');

    expect(beta["src/index.ts"]).toContain('name: "@beta/zay-plugin-stripe"');
    expect(beta["src/index.ts"]).toContain('key: "beta-stripe:read"');
    expect(beta["src/index.ts"]).toContain('ctx.mountStoreRouter("/beta-stripe", storeRouter)');
    expect(beta["src/admin.tsx"]).toContain('id: "beta-stripe-order-widget"');

    expect(unscoped["src/index.ts"]).toContain('key: "stripe:read"');
    expect(unscoped["src/admin.tsx"]).toContain('id: "stripe-order-widget"');
  });

  it("prevents normalized-name collisions between underscores, dots, and hyphens deterministically", () => {
    const hyphenNs = derivePluginNamespace("zay-plugin-gift-card", toSlug("zay-plugin-gift-card"));
    const underscoreNs = derivePluginNamespace(
      "zay-plugin-gift_card",
      toSlug("zay-plugin-gift_card"),
    );
    const dotNs = derivePluginNamespace("zay-plugin-gift.card", toSlug("zay-plugin-gift.card"));

    expect(hyphenNs).toBe("gift-card");
    expect(underscoreNs).toMatch(/^gift-card-[a-f0-9]{6}$/);
    expect(dotNs).toMatch(/^gift-card-[a-f0-9]{6}$/);
    expect(new Set([hyphenNs, underscoreNs, dotNs]).size).toBe(3);

    // Deterministic across repeated derivations
    expect(derivePluginNamespace("zay-plugin-gift_card", "gift-card")).toBe(underscoreNs);

    // Names reserved by @zay/core are prefixed so PluginLoader accepts them
    expect(derivePluginNamespace("zay-plugin-orders", "orders")).toBe("plugin-orders");
    expect(derivePluginNamespace("@acme/zay-plugin-orders", "orders")).toBe("acme-orders");
    expect(derivePluginNamespace("zay-plugin-uploads", "uploads")).toBe("plugin-uploads");

    // Scoped separator collision (`@acme_co/...` vs `@acme-co/...`)
    const scopedHyphen = derivePluginNamespace("@acme-co/zay-plugin-s3", "s3");
    const scopedUnderscore = derivePluginNamespace("@acme_co/zay-plugin-s3", "s3");
    expect(scopedHyphen).toBe("acme-co-s3");
    expect(scopedUnderscore).toMatch(/^acme-co-s3-[a-f0-9]{6}$/);
    expect(scopedUnderscore).not.toBe(scopedHyphen);

    // Verify rendered files preserve exact npm package name and isolated namespace
    const underscoreFiles = renderPluginFiles({
      packageName: "zay-plugin-gift_card",
      slug: "gift-card",
      camelName: "giftCard",
    });
    expect(JSON.parse(underscoreFiles["package.json"]).name).toBe("zay-plugin-gift_card");
    expect(underscoreFiles["src/index.ts"]).toContain(`key: "${underscoreNs}:read"`);
    expect(underscoreFiles["src/admin.tsx"]).toContain(`id: "${underscoreNs}-order-widget"`);
  });
});

describe("parsePluginArgs", () => {
  it("parses positional arguments and flags", () => {
    expect(parsePluginArgs(["zay-plugin-s3", "./plugins/s3", "--force"])).toEqual({
      name: "zay-plugin-s3",
      targetDir: "./plugins/s3",
      force: true,
      help: false,
    });

    expect(parsePluginArgs(["--help"])).toEqual({
      name: undefined,
      targetDir: undefined,
      force: false,
      help: true,
    });
  });

  it("derives a stable slug from scoped and prefixed package names", () => {
    expect(toSlug("@acme/zay-plugin-stripe")).toBe("stripe");
    expect(toSlug("zay-plugin-Gift_Card")).toBe("gift-card");
  });
});

describe("createPlugin", () => {
  it("writes the generated plugin into an empty target directory", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "s3");

    const result = await createPlugin({ name: "zay-plugin-s3", targetDir });

    expect(result.targetDir).toBe(targetDir);
    expect(result.files).toContain("src/admin.tsx");

    const manifest = JSON.parse(await readFile(join(targetDir, "package.json"), "utf8"));
    expect(manifest.name).toBe("zay-plugin-s3");
  });

  it("refuses to scaffold into a non-empty directory without --force", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "existing");
    await mkdir(targetDir, { recursive: true });
    await writeFile(join(targetDir, "keep.txt"), "user content", "utf8");

    await expect(createPlugin({ name: "zay-plugin-s3", targetDir })).rejects.toBeInstanceOf(
      NonEmptyTargetDirectoryError,
    );
  });

  it("overwrites generated files with --force while leaving unrelated files intact", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "existing");
    await mkdir(targetDir, { recursive: true });
    await writeFile(join(targetDir, "package.json"), '{"name":"stale"}', "utf8");
    await writeFile(join(targetDir, "keep.txt"), "user content", "utf8");

    await createPlugin({ name: "@acme/zay-plugin-stripe", targetDir, force: true });

    const manifest = JSON.parse(await readFile(join(targetDir, "package.json"), "utf8"));
    expect(manifest.name).toBe("@acme/zay-plugin-stripe");
    expect(await readFile(join(targetDir, "keep.txt"), "utf8")).toBe("user content");
  });

  it("rolls back newly created files on partial write failure without deleting unrelated user files", async () => {
    const root = await makeTempDir();
    const freshDir = join(root, "fresh-fail");
    let calls = 0;

    await expect(
      createPlugin({
        name: "zay-plugin-fresh",
        targetDir: freshDir,
        writeFileFn: async (filePath, content, encoding) => {
          calls += 1;
          if (calls === 3) {
            throw new Error("Simulated write failure");
          }
          await writeFile(filePath, content, encoding);
        },
      }),
    ).rejects.toThrow("Simulated write failure");

    expect(await pathExists(freshDir)).toBe(false);

    const existingDir = await makeTempDir();
    await writeFile(join(existingDir, "keep.txt"), "preserve", "utf8");
    let forcedCalls = 0;

    await expect(
      createPlugin({
        name: "zay-plugin-forced",
        targetDir: existingDir,
        force: true,
        writeFileFn: async (filePath, content, encoding) => {
          forcedCalls += 1;
          if (forcedCalls === 3) {
            throw new Error("Simulated forced write failure");
          }
          await writeFile(filePath, content, encoding);
        },
      }),
    ).rejects.toThrow("Simulated forced write failure");

    expect(await readFile(join(existingDir, "keep.txt"), "utf8")).toBe("preserve");
    expect(await pathExists(join(existingDir, "AGENTS.md"))).toBe(false);
    expect(await pathExists(join(existingDir, "package.json"))).toBe(false);
  });

  it("prefixes numeric-leading identifiers so generated TypeScript compiles cleanly", () => {
    expect(toPascal("2fa")).toBe("Plugin2fa");
    expect(toCamel("2fa")).toBe("plugin2fa");
    const files = renderPluginFiles({
      packageName: "zay-plugin-2fa",
      slug: "2fa",
      pascalName: toPascal("2fa"),
      camelName: toCamel("2fa"),
    });
    expect(files["src/index.ts"]).toContain("export interface Plugin2faOptions");
    expect(files["src/index.ts"]).toContain("export function plugin2faPlugin");
  });

  it("rejects unknown CLI flags, extra positional args, and invalid plugin names", async () => {
    expect(() => parsePluginArgs(["zay-plugin-s3", "--unknown"])).toThrow(
      InvalidPluginArgumentsError,
    );
    expect(() => parsePluginArgs(["zay-plugin-s3", "dir", "extra"])).toThrow(
      InvalidPluginArgumentsError,
    );

    const root = await makeTempDir();
    await expect(createPlugin({ name: "   ", targetDir: join(root, "empty") })).rejects.toThrow(
      InvalidPluginArgumentsError,
    );
    await expect(
      createPlugin({ name: 'foo"bar', targetDir: join(root, "bad-quote") }),
    ).rejects.toThrow(InvalidPluginArgumentsError);
    await expect(
      createPlugin({ name: "my plugin", targetDir: join(root, "bad-space") }),
    ).rejects.toThrow(InvalidPluginArgumentsError);
    await expect(
      createPlugin({ name: "@acme/a/b", targetDir: join(root, "bad-slash") }),
    ).rejects.toThrow(InvalidPluginArgumentsError);
  });

  it("rejects a target path that exists as a regular file", async () => {
    const root = await makeTempDir();
    const filePath = join(root, "occupied-file");
    await writeFile(filePath, "not a directory", "utf8");

    await expect(
      createPlugin({ name: "zay-plugin-s3", targetDir: filePath, force: true }),
    ).rejects.toThrow(InvalidPluginArgumentsError);
  });

  it("generates a plugin that passes tsc --noEmit, tsup build, export verification, and runtime plugin + Admin SDK contracts", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "acme-2fa-plugin");

    await scaffoldAndBuildPlugin("@acme/zay-plugin-2fa", targetDir);

    // Verify package.json exports resolve to real generated build artifacts
    const pkg = JSON.parse(await readFile(join(targetDir, "package.json"), "utf8")) as {
      exports: Record<string, { types: string; import: string; default: string }>;
    };

    for (const entry of Object.values(pkg.exports)) {
      expect(await pathExists(join(targetDir, entry.import))).toBe(true);
      expect(await pathExists(join(targetDir, entry.types))).toBe(true);
      expect(await pathExists(join(targetDir, entry.default))).toBe(true);
    }

    const corePkg = JSON.parse(
      await readFile(join(WORKSPACE_ROOT, "packages/core/package.json"), "utf8"),
    ) as { version: string };

    // Execute real Node ESM import of built dist/index.js & dist/admin.js and verify
    // @zay/types schema, setup(ctx)/teardown(), RBAC HTTP enforcement, and @zay/admin-sdk gating.
    const verifyScript = `
      import { Hono } from "hono";
      import { zayPluginMetadataSchema } from "@zay/types";
      import { collectZoneWidgets } from "@zay/admin-sdk";
      import createPluginFn from "./dist/index.js";
      import { adminExtension } from "./dist/admin.js";

      const plugin = createPluginFn();

      zayPluginMetadataSchema.parse({
        name: plugin.name,
        version: plugin.version,
        description: plugin.description,
        compatibility: plugin.compatibility,
        capabilities: plugin.capabilities,
      });

      const publicConfigs = {};
      const storeRouters = new Map();
      const adminRouters = new Map();
      let unsubscribed = false;

      const fakeRbac = {
        hasPermission: (principal, required) =>
          Boolean(principal.roles?.includes("admin")) && required === "acme-2fa:read",
      };

      await plugin.setup({
        pluginName: plugin.name,
        rbac: fakeRbac,
        registerPublicConfig: (ns, data) => {
          publicConfigs[ns] = data;
        },
        mountStoreRouter: (basePath, router) => {
          storeRouters.set(basePath, router);
        },
        mountAdminRouter: (basePath, router) => {
          adminRouters.set(basePath, router);
        },
        events: {
          subscribe: () => () => {
            unsubscribed = true;
          },
        },
      });

      const storeRouter = storeRouters.get("/acme-2fa");
      const pingRes = await storeRouter.request("/ping");
      const pingBody = await pingRes.json();

      const adminHost = new Hono();
      adminHost.use("*", async (c, next) => {
        const role = c.req.header("x-role");
        c.set("principal", role ? { id: "u1", roles: [role] } : null);
        await next();
      });
      adminHost.route("/acme-2fa", adminRouters.get("/acme-2fa"));

      const unauthStatus = (await adminHost.request("/acme-2fa/status")).status;
      const forbiddenStatus = (
        await adminHost.request("/acme-2fa/status", { headers: { "x-role": "viewer" } })
      ).status;
      const okRes = await adminHost.request("/acme-2fa/status", {
        headers: { "x-role": "admin" },
      });
      const okBody = await okRes.json();

      await plugin.teardown?.();

      const hiddenWidgets = collectZoneWidgets([adminExtension], "order.details.after", []);
      const visibleWidgets = collectZoneWidgets([adminExtension], "order.details.after", [
        "acme-2fa:read",
      ]).map((w) => w.id);

      console.log(
        JSON.stringify({
          pluginName: plugin.name,
          coreCompat: plugin.compatibility?.core,
          permissions: plugin.permissions?.map((p) => p.key),
          publicConfigs,
          pingStatus: pingRes.status,
          pingBody,
          unauthStatus,
          forbiddenStatus,
          okStatus: okRes.status,
          okBody,
          unsubscribed,
          hiddenWidgets,
          visibleWidgets,
        }),
      );
    `;

    const { stdout } = await execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", verifyScript],
      { cwd: targetDir },
    );

    const runtimeResult = JSON.parse(stdout.trim()) as {
      pluginName: string;
      coreCompat: string;
      permissions: string[];
      publicConfigs: Record<string, unknown>;
      pingStatus: number;
      pingBody: unknown;
      unauthStatus: number;
      forbiddenStatus: number;
      okStatus: number;
      okBody: unknown;
      unsubscribed: boolean;
      hiddenWidgets: unknown[];
      visibleWidgets: string[];
    };

    expect(runtimeResult.pluginName).toBe("@acme/zay-plugin-2fa");
    expect(satisfiesSemverRange(corePkg.version, runtimeResult.coreCompat)).toBe(true);
    expect(runtimeResult.permissions).toEqual(["acme-2fa:read"]);
    expect(runtimeResult.publicConfigs).toEqual({ "acme-2fa": { enabled: true } });
    expect(runtimeResult.pingStatus).toBe(200);
    expect(runtimeResult.pingBody).toEqual({
      data: { plugin: "@acme/zay-plugin-2fa", ok: true },
    });
    expect(runtimeResult.unauthStatus).toBe(401);
    expect(runtimeResult.forbiddenStatus).toBe(403);
    expect(runtimeResult.okStatus).toBe(200);
    expect(runtimeResult.okBody).toEqual({
      data: { plugin: "@acme/zay-plugin-2fa", status: "active" },
    });
    expect(runtimeResult.unsubscribed).toBe(true);
    expect(runtimeResult.hiddenWidgets).toEqual([]);
    expect(runtimeResult.visibleWidgets).toEqual(["acme-2fa-order-widget"]);
  }, 30000);
});

describe("runPluginCli", () => {
  it("exits with code 0 for --help and -h, and code 1 when no plugin name is provided", async () => {
    const logs: string[] = [];
    const errors: string[] = [];
    const io = {
      log: (msg: string) => logs.push(msg),
      error: (msg: string) => errors.push(msg),
    };

    expect(await runPluginCli(["--help"], io)).toBe(0);
    expect(await runPluginCli(["-h"], io)).toBe(0);
    expect(await runPluginCli([], io)).toBe(1);
    expect(logs.length).toBe(3);
    expect(errors).toHaveLength(0);
  });
});
