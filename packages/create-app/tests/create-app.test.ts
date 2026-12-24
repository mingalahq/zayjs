import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  InvalidAppArgumentsError,
  NonEmptyTargetDirectoryError,
  parseAppArgs,
  runAppCli,
  toDisplayName,
  toSlug,
} from "../src/runner.js";
import { FRAMEWORK_VERSION_RANGE } from "../src/templates.js";

const execFileAsync = promisify(execFile);
const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("create-zay-app CLI", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();

      if (dir) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  async function makeTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "zay-create-app-"));
    tempDirs.push(dir);
    return dir;
  }

  async function pathExists(p: string): Promise<boolean> {
    try {
      await access(p);
      return true;
    } catch {
      return false;
    }
  }

  it("normalizes app names and display names", () => {
    expect(toSlug("my-store")).toBe("my-store");
    expect(toSlug("@acme/yangon-shop")).toBe("yangon-shop");
    expect(toDisplayName("yangon-shop")).toBe("Yangon Shop");
  });

  it("parses flags, independent country/currency defaults, and rejects invalid arguments", () => {
    expect(parseAppArgs(["my-store"])).toEqual({
      name: "my-store",
      targetDir: undefined,
      currency: "usd",
      country: "us",
      port: 9000,
      redis: false,
      force: false,
      help: false,
    });

    // Independent country and currency (e.g. Myanmar store selling in USD)
    expect(
      parseAppArgs([
        "@acme/yangon-shop",
        "./out",
        "--currency",
        "USD",
        "--country",
        "MM",
        "--port",
        "8080",
        "--redis",
        "--force",
      ]),
    ).toEqual({
      name: "@acme/yangon-shop",
      targetDir: "./out",
      currency: "usd",
      country: "mm",
      port: 8080,
      redis: true,
      force: true,
      help: false,
    });

    // Default country follows currency preset when --country is omitted
    expect(parseAppArgs(["tokyo-shop", "--currency", "jpy"]).country).toBe("jp");
    expect(parseAppArgs(["yangon-shop", "--currency", "mmk"]).country).toBe("mm");

    expect(() => parseAppArgs(["my-store", "--unknown"])).toThrow(InvalidAppArgumentsError);
    expect(() => parseAppArgs(["my-store", "--currency", "dollars"])).toThrow(
      InvalidAppArgumentsError,
    );
    expect(() => parseAppArgs(["my-store", "--currency", "zzz"])).toThrow(InvalidAppArgumentsError);
    expect(() => parseAppArgs(["my-store", "--country", "usa"])).toThrow(InvalidAppArgumentsError);
    expect(() => parseAppArgs(["my-store", "--port", "99999"])).toThrow(InvalidAppArgumentsError);
    expect(() => parseAppArgs(["my-store", "--port", "0"])).toThrow(InvalidAppArgumentsError);
    expect(() => parseAppArgs(["a", "b", "c"])).toThrow(InvalidAppArgumentsError);
  });

  it("scaffolds all expected store files with centralized @zay/config, independent country/currency, and optional Redis", async () => {
    const baseDir = await makeTempDir();
    const targetDir = join(baseDir, "yangon-shop");

    const result = await createApp({
      name: "@acme/yangon-shop",
      targetDir,
      currency: "usd",
      country: "mm",
      port: 9100,
      redis: true,
    });

    expect(result.targetDir).toBe(targetDir);
    expect(result.files).toEqual([
      ".env.example",
      ".gitignore",
      "README.md",
      "package.json",
      "src/index.ts",
      "src/modules/.gitkeep",
      "src/scripts/migrate.ts",
      "src/scripts/seed.ts",
      "tsconfig.json",
      "zay.config.ts",
    ]);

    const pkg = JSON.parse(await readFile(join(targetDir, "package.json"), "utf8")) as {
      name: string;
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
    };
    expect(pkg.name).toBe("@acme/yangon-shop");
    expect(pkg.scripts.start).toContain("dist/src/index.js");
    expect(pkg.dependencies["@zay/core"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.dependencies["@zay/db"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.dependencies["@zay/utils"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.dependencies["@zay/queue-bullmq"]).toBe(FRAMEWORK_VERSION_RANGE);

    const configSource = await readFile(join(targetDir, "zay.config.ts"), "utf8");
    expect(configSource).toContain('import { loadEnv } from "@zay/config"');
    expect(configSource).toContain("queueBullMQPlugin");
    expect(configSource).not.toContain("process.env.");

    const indexSource = await readFile(join(targetDir, "src/index.ts"), "utf8");
    expect(indexSource).toContain("createDbClient");
    expect(indexSource).toContain("createZayKernel(config,");
    expect(indexSource).toContain("shutdownPromise");

    const seedSource = await readFile(join(targetDir, "src/scripts/seed.ts"), "utf8");
    expect(seedSource).toContain('const DEFAULT_CURRENCY = "usd"');
    expect(seedSource).toContain('toRegionCountryInput("mm", "Myanmar")');
    expect(seedSource).toContain("ZAY_ALLOW_PROD_SEED");
  });

  it("refuses to overwrite a non-empty directory unless --force is passed and preserves unrelated user files", async () => {
    const targetDir = await makeTempDir();
    await writeFile(join(targetDir, "existing.txt"), "keep", "utf8");

    await expect(createApp({ name: "my-store", targetDir })).rejects.toThrow(
      NonEmptyTargetDirectoryError,
    );

    const forced = await createApp({ name: "my-store", targetDir, force: true });
    expect(forced.files).toContain("zay.config.ts");
    expect(await readFile(join(targetDir, "existing.txt"), "utf8")).toBe("keep");
  });

  it("cleans up newly created files on partial generation failure without removing unrelated files", async () => {
    // Fresh directory: removed completely on failure
    const baseDir = await makeTempDir();
    const freshTarget = join(baseDir, "partial-fresh");
    let count = 0;

    await expect(
      createApp({
        name: "partial-fresh",
        targetDir: freshTarget,
        writeFileFn: async (filePath, content, encoding) => {
          count += 1;
          if (count === 3) {
            throw new Error("Simulated disk full");
          }
          await writeFile(filePath, content, encoding);
        },
      }),
    ).rejects.toThrow("Simulated disk full");

    expect(await pathExists(freshTarget)).toBe(false);

    // Pre-existing directory with --force: keeps user file, removes partial generated files
    const existingTarget = await makeTempDir();
    await writeFile(join(existingTarget, "keep-me.txt"), "safe", "utf8");
    let countForced = 0;

    await expect(
      createApp({
        name: "partial-forced",
        targetDir: existingTarget,
        force: true,
        writeFileFn: async (filePath, content, encoding) => {
          countForced += 1;
          if (countForced === 3) {
            throw new Error("Simulated write failure");
          }
          await writeFile(filePath, content, encoding);
        },
      }),
    ).rejects.toThrow("Simulated write failure");

    expect(await readFile(join(existingTarget, "keep-me.txt"), "utf8")).toBe("safe");
    expect(await pathExists(join(existingTarget, "package.json"))).toBe(false);
  });

  it("generates TypeScript applications (standard and --redis) that compile cleanly against workspace packages", async () => {
    const tscBin = join(WORKSPACE_ROOT, "node_modules/.bin/tsc");

    for (const redis of [false, true]) {
      const baseDir = await makeTempDir();
      const targetDir = join(baseDir, redis ? "compiled-redis-app" : "compiled-app");

      await createApp({
        name: redis ? "compiled-redis-app" : "compiled-app",
        targetDir,
        currency: "mmk",
        country: "mm",
        redis,
      });

      // Symlink workspace @zay/* packages and root node_modules dependencies so real `tsc --noEmit` resolves exact public types
      const appNodeModules = join(targetDir, "node_modules");
      const zayScopeDir = join(appNodeModules, "@zay");
      await mkdir(zayScopeDir, { recursive: true });

      const workspacePackages: Record<string, string> = {
        config: "packages/config",
        core: "packages/core",
        db: "packages/db",
        types: "packages/types",
        utils: "packages/utils",
        "queue-bullmq": "plugins/queue-bullmq",
      };

      for (const [name, relPath] of Object.entries(workspacePackages)) {
        await symlink(join(WORKSPACE_ROOT, relPath), join(zayScopeDir, name), "dir");
      }

      const honoScopeDir = join(appNodeModules, "@hono");
      await mkdir(honoScopeDir, { recursive: true });
      await symlink(
        join(WORKSPACE_ROOT, "apps/server/node_modules/@hono/node-server"),
        join(honoScopeDir, "node-server"),
        "dir",
      );

      const typesScopeDir = join(appNodeModules, "@types");
      await mkdir(typesScopeDir, { recursive: true });
      await symlink(
        join(WORKSPACE_ROOT, "packages/create-app/node_modules/@types/node"),
        join(typesScopeDir, "node"),
        "dir",
      );

      await execFileAsync(tscBin, ["--noEmit", "-p", join(targetDir, "tsconfig.json")], {
        cwd: targetDir,
      });
    }
  }, 30_000);

  it("returns proper exit codes from runAppCli", async () => {
    const io = { log: vi.fn(), error: vi.fn() };

    expect(await runAppCli(["--help"], io)).toBe(0);
    expect(await runAppCli([], io)).toBe(1);
    expect(await runAppCli(["--bad-flag"], io)).toBe(1);

    const baseDir = await makeTempDir();
    const targetDir = join(baseDir, "demo-store");
    expect(await runAppCli(["demo-store", targetDir], io)).toBe(0);
  });
});
