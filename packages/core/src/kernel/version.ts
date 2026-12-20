import { createRequire } from "node:module";

declare const __ZAY_CORE_VERSION__: string | undefined;

function resolveCoreVersion(): string {
  if (typeof __ZAY_CORE_VERSION__ === "string" && __ZAY_CORE_VERSION__.length > 0) {
    return __ZAY_CORE_VERSION__;
  }

  const require = createRequire(import.meta.url);
  const pkg = require("../../package.json") as { version?: string };

  if (typeof pkg.version !== "string" || pkg.version.trim().length === 0) {
    throw new Error("[zay:core] Unable to resolve @zay/core version from package.json.");
  }

  return pkg.version;
}

/**
 * Installed `@zay/core` SemVer version.
 * Inlined from `packages/core/package.json` at build time by `tsup`, with a
 * direct `package.json` fallback when executing TypeScript sources in tests.
 */
export const ZAY_KERNEL_VERSION: string = resolveCoreVersion();
