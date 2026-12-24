import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { moduleManifestSchema } from "@zay/types";
import { afterEach, describe, expect, it } from "vitest";
import {
  createModule,
  InvalidModuleArgumentsError,
  NonEmptyTargetDirectoryError,
  parseModuleArgs,
  runModuleCli,
  toCamel,
  toPascal,
  toSlug,
} from "../src/runner.js";
import { FRAMEWORK_VERSION_RANGE, renderModuleFiles } from "../src/templates.js";

const execFileAsync = promisify(execFile);
const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "zay-module-"));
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

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("create-zay-module", () => {
  it("renders a complete private custom business module matching ZayJS contracts", () => {
    const files = renderModuleFiles({
      packageName: "restaurant",
      slug: "restaurant",
      snake: "restaurant",
      pascalName: "Restaurant",
      camelName: "restaurant",
      distribution: "private",
    });

    expect(Object.keys(files)).toContain("src/index.ts");
    expect(Object.keys(files)).toContain("src/schema.ts");
    expect(Object.keys(files)).toContain("src/service.ts");
    expect(Object.keys(files)).toContain("src/routes.ts");
    expect(Object.keys(files)).toContain("src/admin.tsx");
    expect(Object.keys(files)).toContain("tests/restaurant.test.ts");
    expect(files["src/index.ts"]).toContain('distribution: "private"');
    expect(files["src/index.ts"]).toContain("defineModule");
    expect(files["src/index.ts"]).toContain("ctx.config.defaultStatus");
    expect(files["src/admin.tsx"].startsWith('"use client";')).toBe(true);
    expect(files["src/service.ts"]).toContain('import { randomUUID } from "node:crypto"');
    expect(files["src/service.ts"]).toContain("Record name is required");
    expect(files["README.md"]).toContain('import type { ZayConfig } from "@zay/types"');
    expect(files["README.md"]).not.toContain("defineConfig");
  });

  it("renders a public publishable module package with synced framework version ranges", () => {
    const files = renderModuleFiles({
      packageName: "@acme/zay-module-loyalty",
      slug: "loyalty",
      snake: "loyalty",
      pascalName: "Loyalty",
      camelName: "loyalty",
      distribution: "public",
    });

    const pkg = JSON.parse(files["package.json"]);
    expect(pkg.private).toBe(false);
    expect(pkg.name).toBe("@acme/zay-module-loyalty");
    expect(pkg.dependencies["@zay/module-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(pkg.peerDependencies["@zay/admin-sdk"]).toBe(FRAMEWORK_VERSION_RANGE);
    expect(files["src/index.ts"]).toContain('distribution: "public"');
  });

  it("prevents collisions between differently scoped public modules sharing the same slug", () => {
    const acmeFiles = renderModuleFiles({
      packageName: "@acme/zay-module-loyalty",
      slug: "loyalty",
      snake: "loyalty",
      pascalName: "Loyalty",
      camelName: "loyalty",
      distribution: "public",
    });
    const betaFiles = renderModuleFiles({
      packageName: "@beta/zay-module-loyalty",
      slug: "loyalty",
      snake: "loyalty",
      pascalName: "Loyalty",
      camelName: "loyalty",
      distribution: "public",
    });

    expect(acmeFiles["src/index.ts"]).toContain('tablePrefix: "mod_acme_loyalty_"');
    expect(betaFiles["src/index.ts"]).toContain('tablePrefix: "mod_beta_loyalty_"');
    expect(acmeFiles["src/routes.ts"]).toContain('"acme-loyalty:read"');
    expect(betaFiles["src/routes.ts"]).toContain('"beta-loyalty:read"');
    expect(acmeFiles["src/admin.tsx"]).toContain('id: "acme-loyalty.dashboard-card"');
    expect(betaFiles["src/admin.tsx"]).toContain('id: "beta-loyalty.dashboard-card"');
    expect(acmeFiles["src/schema.ts"]).toContain("mod_acme_loyalty_records");
    expect(betaFiles["src/schema.ts"]).toContain("mod_beta_loyalty_records");
  });

  it("produces valid moduleManifestSchema tablePrefix and SQL identifiers for numeric-leading names", () => {
    expect(toPascal("2fa")).toBe("Mod2fa");
    expect(toCamel("2fa")).toBe("mod2fa");

    const files = renderModuleFiles({
      packageName: "2fa",
      slug: "2fa",
      snake: "2fa",
      pascalName: toPascal("2fa"),
      camelName: toCamel("2fa"),
      distribution: "private",
    });

    expect(files["src/schema.ts"]).toContain("export const mod2faRecords");
    expect(files["src/schema.ts"]).toContain('pgTable("mod_m2fa_records"');
    expect(files["src/schema.ts"]).toContain("CREATE TABLE IF NOT EXISTS mod_m2fa_records");
    expect(files["src/schema.ts"]).toContain("DROP TABLE IF EXISTS mod_m2fa_records;");
    expect(files["src/service.ts"]).toContain("export class Mod2faService");
    expect(files["src/index.ts"]).toContain("export function createMod2faModule");
    expect(files["src/index.ts"]).toContain('tablePrefix: "mod_m2fa_"');

    const parsed = moduleManifestSchema.parse({
      name: "2fa",
      version: "0.1.0",
      distribution: "private",
      compatibility: { core: ">=0.1.0 <1.0.0", sdk: FRAMEWORK_VERSION_RANGE },
      capabilities: ["2fa"],
      tablePrefix: "mod_m2fa_",
    });
    expect(parsed.tablePrefix).toBe("mod_m2fa_");
  });
});

describe("parseModuleArgs", () => {
  it("parses positional arguments and distribution flags", () => {
    expect(parseModuleArgs(["restaurant", "./src/modules/restaurant", "--public"])).toEqual({
      name: "restaurant",
      targetDir: "./src/modules/restaurant",
      distribution: "public",
      force: false,
      help: false,
    });

    expect(parseModuleArgs(["@acme/zay-module-loyalty"])).toEqual({
      name: "@acme/zay-module-loyalty",
      targetDir: undefined,
      distribution: "private",
      force: false,
      help: false,
    });
  });

  it("detects --force and help flags without treating them as names", () => {
    expect(parseModuleArgs(["restaurant", "--force"]).force).toBe(true);
    expect(parseModuleArgs(["--help"]).help).toBe(true);
    expect(parseModuleArgs(["-h"]).help).toBe(true);
    expect(parseModuleArgs([]).name).toBeUndefined();
  });

  it("derives a stable slug from scoped and prefixed package names", () => {
    expect(toSlug("@acme/zay-module-gift-card")).toBe("gift-card");
    expect(toSlug("zay-module-Loyalty_Program")).toBe("loyalty-program");
  });
});

describe("createModule", () => {
  it("writes every generated file into an empty target directory", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "restaurant");

    const result = await createModule({
      name: "restaurant",
      targetDir,
      distribution: "private",
    });

    expect(result.targetDir).toBe(targetDir);
    expect(result.distribution).toBe("private");
    expect(result.files).toContain("src/index.ts");

    const manifest = JSON.parse(await readFile(join(targetDir, "package.json"), "utf8"));
    expect(manifest.name).toBe("restaurant");
    expect(manifest.private).toBe(true);
  });

  it("refuses to scaffold into a non-empty directory without --force", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "existing");
    await mkdir(targetDir, { recursive: true });
    await writeFile(join(targetDir, "keep.txt"), "user content", "utf8");

    await expect(createModule({ name: "restaurant", targetDir })).rejects.toBeInstanceOf(
      NonEmptyTargetDirectoryError,
    );
  });

  it("overwrites generated files with --force while leaving unrelated files intact", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "existing");
    await mkdir(targetDir, { recursive: true });
    await writeFile(join(targetDir, "package.json"), '{"name":"stale"}', "utf8");
    await writeFile(join(targetDir, "keep.txt"), "user content", "utf8");

    const result = await createModule({
      name: "@acme/zay-module-loyalty",
      targetDir,
      distribution: "public",
      force: true,
    });

    expect(result.files).toContain("src/index.ts");
    const manifest = JSON.parse(await readFile(join(targetDir, "package.json"), "utf8"));
    expect(manifest.name).toBe("@acme/zay-module-loyalty");
    expect(manifest.private).toBe(false);
    expect(await readFile(join(targetDir, "keep.txt"), "utf8")).toBe("user content");
  });

  it("rolls back newly created files on partial write failure without deleting unrelated user files", async () => {
    const root = await makeTempDir();
    const freshDir = join(root, "fresh-fail");
    let calls = 0;

    await expect(
      createModule({
        name: "fresh-fail",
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
      createModule({
        name: "forced-fail",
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
    expect(await pathExists(join(existingDir, "package.json"))).toBe(false);
  });

  it("generates a module that passes real tsc --noEmit and tsup build against workspace SDKs", async () => {
    const root = await makeTempDir();
    const targetDir = join(root, "loyalty-mod");

    await createModule({
      name: "@acme/zay-module-2fa",
      targetDir,
      distribution: "public",
    });

    const modNodeModules = join(targetDir, "node_modules");
    const zayScope = join(modNodeModules, "@zay");
    const typesScope = join(modNodeModules, "@types");
    await mkdir(zayScope, { recursive: true });
    await mkdir(typesScope, { recursive: true });

    await symlink(join(WORKSPACE_ROOT, "packages/module-sdk"), join(zayScope, "module-sdk"), "dir");
    await symlink(join(WORKSPACE_ROOT, "packages/admin-sdk"), join(zayScope, "admin-sdk"), "dir");
    await symlink(join(WORKSPACE_ROOT, "packages/types"), join(zayScope, "types"), "dir");
    await symlink(
      join(WORKSPACE_ROOT, "packages/core/node_modules/hono"),
      join(modNodeModules, "hono"),
      "dir",
    );
    await symlink(
      join(WORKSPACE_ROOT, "packages/types/node_modules/zod"),
      join(modNodeModules, "zod"),
      "dir",
    );
    await symlink(
      join(WORKSPACE_ROOT, "packages/db/node_modules/drizzle-orm"),
      join(modNodeModules, "drizzle-orm"),
      "dir",
    );
    await symlink(
      join(WORKSPACE_ROOT, "packages/admin-sdk/node_modules/react"),
      join(modNodeModules, "react"),
      "dir",
    );
    await symlink(
      join(WORKSPACE_ROOT, "packages/admin-sdk/node_modules/@types/react"),
      join(typesScope, "react"),
      "dir",
    );
    await symlink(
      join(WORKSPACE_ROOT, "packages/create-module/node_modules/tsup"),
      join(modNodeModules, "tsup"),
      "dir",
    );
    await symlink(
      join(WORKSPACE_ROOT, "packages/create-module/node_modules/@types/node"),
      join(typesScope, "node"),
      "dir",
    );

    const tscBin = join(WORKSPACE_ROOT, "node_modules/.bin/tsc");
    const tsupBin = join(WORKSPACE_ROOT, "node_modules/.bin/tsup");

    try {
      await execFileAsync(tscBin, ["--noEmit", "-p", join(targetDir, "tsconfig.json")], {
        cwd: targetDir,
      });
    } catch (err) {
      const execErr = err as { stdout?: string; stderr?: string };
      throw new Error(
        `Generated module tsc failed:\n${execErr.stdout ?? ""}\n${execErr.stderr ?? ""}`,
      );
    }

    try {
      await execFileAsync(tsupBin, [], { cwd: targetDir });
    } catch (err) {
      const execErr = err as { stdout?: string; stderr?: string };
      throw new Error(
        `Generated module tsup failed:\n${execErr.stdout ?? ""}\n${execErr.stderr ?? ""}`,
      );
    }

    expect(await pathExists(join(targetDir, "dist/index.js"))).toBe(true);
    expect(await pathExists(join(targetDir, "dist/index.d.ts"))).toBe(true);
    expect(await pathExists(join(targetDir, "dist/admin.js"))).toBe(true);
    expect(await pathExists(join(targetDir, "dist/admin.d.ts"))).toBe(true);
  }, 30_000);

  it("rejects conflicting distribution flags, unknown flags, and invalid module names", async () => {
    expect(() => parseModuleArgs(["loyalty", "--public", "--private"])).toThrow(
      InvalidModuleArgumentsError,
    );
    expect(() => parseModuleArgs(["loyalty", "--unknown"])).toThrow(InvalidModuleArgumentsError);
    expect(() => parseModuleArgs(["loyalty", "dir", "extra"])).toThrow(InvalidModuleArgumentsError);

    const root = await makeTempDir();
    await expect(createModule({ name: "---", targetDir: join(root, "bad") })).rejects.toThrow(
      InvalidModuleArgumentsError,
    );
    await expect(
      createModule({ name: 'foo"bar', targetDir: join(root, "bad-quote") }),
    ).rejects.toThrow(InvalidModuleArgumentsError);
    await expect(
      createModule({ name: "my module", targetDir: join(root, "bad-space") }),
    ).rejects.toThrow(InvalidModuleArgumentsError);
    await expect(
      createModule({ name: "@acme/a/b", targetDir: join(root, "bad-slash") }),
    ).rejects.toThrow(InvalidModuleArgumentsError);
  });

  it("rejects a target path that exists as a regular file", async () => {
    const root = await makeTempDir();
    const filePath = join(root, "occupied-file");
    await writeFile(filePath, "not a directory", "utf8");

    await expect(
      createModule({ name: "restaurant", targetDir: filePath, force: true }),
    ).rejects.toThrow(InvalidModuleArgumentsError);
  });
});

describe("runModuleCli", () => {
  it("exits with code 0 for --help and -h, and code 1 when no module name is provided", async () => {
    const logs: string[] = [];
    const errors: string[] = [];
    const io = {
      log: (msg: string) => logs.push(msg),
      error: (msg: string) => errors.push(msg),
    };

    expect(await runModuleCli(["--help"], io)).toBe(0);
    expect(await runModuleCli(["-h"], io)).toBe(0);
    expect(await runModuleCli([], io)).toBe(1);
    expect(logs.length).toBe(3);
    expect(errors).toHaveLength(0);
  });
});
