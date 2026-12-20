import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("normalizes app names and display names", () => {
    expect(toSlug("my-store")).toBe("my-store");
    expect(toSlug("@acme/yangon-shop")).toBe("yangon-shop");
    expect(toDisplayName("yangon-shop")).toBe("Yangon Shop");
  });

  it("parses flags, defaults, and rejects invalid arguments", () => {
    expect(parseAppArgs(["my-store"])).toEqual({
      name: "my-store",
      targetDir: undefined,
      currency: "usd",
      port: 9000,
      redis: false,
      force: false,
      help: false,
    });

    expect(
      parseAppArgs([
        "yangon-shop",
        "./out",
        "--currency",
        "MMK",
        "--port",
        "8080",
        "--redis",
        "--force",
      ]),
    ).toEqual({
      name: "yangon-shop",
      targetDir: "./out",
      currency: "mmk",
      port: 8080,
      redis: true,
      force: true,
      help: false,
    });

    expect(() => parseAppArgs(["my-store", "--unknown"])).toThrow(InvalidAppArgumentsError);
    expect(() => parseAppArgs(["my-store", "--currency", "dollars"])).toThrow(
      InvalidAppArgumentsError,
    );
    expect(() => parseAppArgs(["my-store", "--port", "99999"])).toThrow(InvalidAppArgumentsError);
    expect(() => parseAppArgs(["a", "b", "c"])).toThrow(InvalidAppArgumentsError);
  });

  it("scaffolds all expected store files with currency, port, and optional Redis plugin", async () => {
    const baseDir = await makeTempDir();
    const targetDir = join(baseDir, "yangon-shop");

    const result = await createApp({
      name: "yangon-shop",
      targetDir,
      currency: "mmk",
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
    expect(pkg.name).toBe("yangon-shop");
    expect(pkg.scripts.dev).toContain("src/index.ts");
    expect(pkg.scripts["db:migrate"]).toContain("migrate.ts");
    expect(pkg.scripts["db:seed"]).toContain("seed.ts");
    expect(pkg.dependencies["@zay/queue-bullmq"]).toBeDefined();

    const envExample = await readFile(join(targetDir, ".env.example"), "utf8");
    expect(envExample).toContain("PORT=9100");
    expect(envExample).toContain("REDIS_URL=");

    const configSource = await readFile(join(targetDir, "zay.config.ts"), "utf8");
    expect(configSource).toContain("queueBullMQPlugin");
    expect(configSource).toContain("trustProxy: false");

    const seedSource = await readFile(join(targetDir, "src/scripts/seed.ts"), "utf8");
    expect(seedSource).toContain('currencyCode: "mmk"');
    expect(seedSource).toContain('iso2: "mm"');
  });

  it("refuses to overwrite a non-empty directory unless --force is passed", async () => {
    const targetDir = await makeTempDir();
    await writeFile(join(targetDir, "existing.txt"), "keep", "utf8");

    await expect(createApp({ name: "my-store", targetDir })).rejects.toThrow(
      NonEmptyTargetDirectoryError,
    );

    const forced = await createApp({ name: "my-store", targetDir, force: true });
    expect(forced.files).toContain("zay.config.ts");
  });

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
