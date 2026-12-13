import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { renderModuleFiles } from "../src/templates.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "zay-module-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("create-zay-module", () => {
  it("renders a complete private custom business module", () => {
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
    expect(files["src/index.ts"]).toContain("ctx.config.defaultStatus ?? options.defaultStatus");
    expect(files["src/admin.tsx"].startsWith('"use client";')).toBe(true);
    expect(files["src/service.ts"]).toContain('import { randomUUID } from "node:crypto"');
    expect(files["src/service.ts"]).not.toContain("Math.random");
  });

  it("renders a public publishable module package when distribution is public", () => {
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
    expect(files["src/index.ts"]).toContain('distribution: "public"');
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

  it("prefixes numeric-leading identifiers so generated TypeScript compiles cleanly", () => {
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
    expect(files["src/service.ts"]).toContain("export class Mod2faService");
    expect(files["src/index.ts"]).toContain("export function createMod2faModule");
  });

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
