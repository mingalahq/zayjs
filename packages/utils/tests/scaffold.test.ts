import { describe, expect, it, vi } from "vitest";
import {
  assertDirectoryWritable,
  NonEmptyTargetDirectoryError,
  renderTemplateString,
  toCamelIdentifier,
  toPackageSlug,
  toPascalIdentifier,
  VALID_NPM_PACKAGE_NAME_REGEX,
} from "../src/index.js";

const fsError = (code: string) => Object.assign(new Error(code), { code });

describe("assertDirectoryWritable", () => {
  const onNotDirectory = (dir: string) => new Error(`not a directory: ${dir}`);
  const check = (readDir: () => Promise<string[]>, force = false) =>
    assertDirectoryWritable("target", force, readDir, onNotDirectory);

  it("accepts missing and empty directories and passes the path to readDir", async () => {
    const readDir = vi.fn(async (_dir: string): Promise<string[]> => []);

    await expect(check(() => Promise.reject(fsError("ENOENT")))).resolves.toBeUndefined();
    await expect(
      assertDirectoryWritable("target", false, readDir, onNotDirectory),
    ).resolves.toBeUndefined();
    expect(readDir).toHaveBeenCalledWith("target");
  });

  it("rejects a non-empty directory unless force is set", async () => {
    const error = await check(async () => ["file.ts"]).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(NonEmptyTargetDirectoryError);
    expect(error).toMatchObject({ targetDir: "target" });
    await expect(check(async () => ["file.ts"], true)).resolves.toBeUndefined();
  });

  it.each([false, true])("uses the caller's error for a file target (force: %s)", async (force) => {
    await expect(check(() => Promise.reject(fsError("ENOTDIR")), force)).rejects.toThrow(
      "not a directory: target",
    );
  });

  it.each([false, true])("rethrows unexpected errors unchanged (force: %s)", async (force) => {
    const denied = fsError("EACCES");

    await expect(check(() => Promise.reject(denied), force)).rejects.toBe(denied);
    await expect(check(() => Promise.reject("plain"), force)).rejects.toBe("plain");
  });
});

describe("package names and identifiers", () => {
  it.each([
    ["my-store", "my-store", "MyStore", "myStore"],
    ["@acme/zay-module-loyalty", "loyalty", "Loyalty", "loyalty"],
    ["zay-module-gift.card_v2", "gift-card-v2", "GiftCardV2", "giftCardV2"],
    ["123", "123", "Mod123", "mod123"],
    ["4ever-young", "4ever-young", "Mod4everYoung", "mod4everYoung"],
    ["--a--b--", "a-b", "AB", "aB"],
    ["", "", "Custom", "custom"],
    ["@scope/", "", "Custom", "custom"],
    ["---", "", "Custom", "custom"],
  ])("derives names from %j", (name, slug, pascal, camel) => {
    expect(toPackageSlug(name, /^zay-module-/)).toBe(slug);
    expect(toPascalIdentifier(slug)).toBe(pascal);
    expect(toCamelIdentifier(slug)).toBe(camel);
    expect(pascal).toMatch(/^[A-Za-z_$][\w$]*$/);
  });

  it("applies a custom numeric prefix", () => {
    expect(toPascalIdentifier("3d-viewer", "Plugin")).toBe("Plugin3dViewer");
  });

  it("validates npm package names", () => {
    for (const name of ["a", "my-store", "@acme/my.pkg_v2"]) {
      expect(VALID_NPM_PACKAGE_NAME_REGEX.test(name)).toBe(true);
    }

    for (const name of ["", "@", "@acme/", "My-Store", "a b", "../up", "a/b", ".hidden", "_x"]) {
      expect(VALID_NPM_PACKAGE_NAME_REGEX.test(name)).toBe(false);
    }
  });

  it("replaces only known tokens and does not treat values as patterns", () => {
    const vars = { name: "$& {{other}}" };

    expect(renderTemplateString("{{name}} {{missing}} {{toString}}", vars)).toBe(
      "$& {{other}} {{missing}} {{toString}}",
    );
  });
});
