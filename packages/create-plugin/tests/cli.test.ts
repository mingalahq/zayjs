import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { renderPluginFiles } from "../src/templates.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "zay-plugin-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("create-zay-plugin templates", () => {
  it("renders all required plugin files with valid JSON manifests", () => {
    const files = renderPluginFiles({
      packageName: "@acme/zay-plugin-loyalty",
      slug: "loyalty",
      camelName: "loyalty",
    });

    expect(Object.keys(files).sort()).toEqual([
      "AGENTS.md",
      "package.json",
      "src/admin.tsx",
      "src/index.ts",
      "tests/loyalty.test.ts",
      "tsconfig.json",
      "tsup.config.ts",
    ]);

    expect(files["package.json"].endsWith("\n")).toBe(true);
    expect(files["tsconfig.json"].endsWith("\n")).toBe(true);
    const pkg = JSON.parse(files["package.json"]);
    expect(pkg.name).toBe("@acme/zay-plugin-loyalty");
    expect(pkg.exports["."].import).toBe("./dist/index.js");
    expect(pkg.exports["./admin"].import).toBe("./dist/admin.js");
    expect(pkg.peerDependencies["@zay/types"]).toBeDefined();
    expect(pkg.peerDependencies["@zay/module-sdk"]).toBeDefined();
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

    expect(files["package.json"].endsWith("\n")).toBe(true);
    expect(files["tsconfig.json"].endsWith("\n")).toBe(true);
    const pkg = JSON.parse(files["package.json"]);
    expect(pkg.devDependencies["@types/react"]).toBeDefined();
    expect(pkg.devDependencies["@types/node"]).toBeDefined();
    expect(pkg.devDependencies["@zay/types"]).toBeDefined();
    expect(pkg.devDependencies["@zay/module-sdk"]).toBeDefined();
    expect(pkg.devDependencies["@zay/admin-sdk"]).toBeDefined();
    expect(pkg.devDependencies.hono).toBeDefined();
    expect(pkg.devDependencies.vitest).toBeDefined();

    const tsconfig = JSON.parse(files["tsconfig.json"]);
    expect(tsconfig.compilerOptions.lib).toContain("DOM");
  });

  it("embeds RBAC permission keys, routes, compatibility, and public config", () => {
    const files = renderPluginFiles({
      packageName: "zay-plugin-gift-card",
      slug: "gift-card",
      camelName: "giftCard",
    });

    expect(files["src/index.ts"]).toContain("export interface GiftCardOptions");
    expect(files["src/index.ts"]).toContain("export function giftCardPlugin");
    expect(files["src/index.ts"]).toContain('key: "gift-card:read"');
    expect(files["src/index.ts"]).toContain('ctx.mountStoreRouter("/gift-card", storeRouter)');
    expect(files["src/index.ts"]).toContain('requireModulePermission(ctx.rbac, "gift-card:read")');
    expect(files["src/index.ts"]).toContain('compatibility: { core: ">=0.1.0 <1.0.0" }');
    expect(files["src/index.ts"]).toContain("export default giftCardPlugin;");
    expect(files["src/index.ts"]).toContain("teardown()");
    expect(files["src/admin.tsx"].startsWith('"use client";')).toBe(true);
    expect(files["src/index.ts"]).toContain('ctx.registerPublicConfig("gift-card"');
    expect(files["src/admin.tsx"]).toContain('id: "gift-card-order-widget"');
    expect(files["src/admin.tsx"]).toContain('requiredPermission: "gift-card:read"');
    expect(files["src/admin.tsx"]).toContain("var(--zay-fg-muted");
    expect(files["AGENTS.md"]).toContain("zay-plugin-gift-card Plugin Guide");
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
