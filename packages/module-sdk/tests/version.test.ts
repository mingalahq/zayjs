import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ZAY_MODULE_SDK_VERSION } from "../src/index.js";

it("keeps ZAY_MODULE_SDK_VERSION in sync with package.json", () => {
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version: string };

  expect(ZAY_MODULE_SDK_VERSION).toBe(packageJson.version);
});
