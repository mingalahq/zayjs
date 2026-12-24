import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isReservedExtensionNamespace, renderTemplateString } from "@zay/utils";

export interface PluginTemplateOptions {
  packageName: string;
  slug: string;
  camelName: string;
  pascalName?: string;
}

const HONO_VERSION_RANGE = "^4.6.20";
const REACT_VERSION_RANGE = "^19.0.0";

function resolveFrameworkVersionRange(): string {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require("../package.json") as { version?: string };

    if (typeof pkg.version === "string" && pkg.version.trim().length > 0) {
      return `^${pkg.version.trim()}`;
    }
  } catch {
    // Fallback when package.json cannot be resolved in unusual bundled environments
  }

  return "^0.1.0";
}

function resolveTemplatesRoot(): string {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(currentDir, "../templates"), resolve(currentDir, "../../templates")];

  for (const dir of candidates) {
    if (existsSync(dir)) {
      return dir;
    }
  }

  throw new Error(
    `[create-zay-plugin] Templates directory not found (checked: ${candidates.join(", ")}).`,
  );
}

function loadTemplate(relPath: string, vars: Record<string, string>): string {
  const raw = readFileSync(join(resolveTemplatesRoot(), relPath), "utf8");

  return renderTemplateString(raw, vars);
}

function extractScopeInfo(packageName: string): { raw: string; cleaned: string } | null {
  if (!packageName.startsWith("@") || !packageName.includes("/")) {
    return null;
  }

  const raw = packageName.slice(1, packageName.indexOf("/"));
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();

  if (!cleaned) {
    return null;
  }

  return { raw, cleaned };
}

/**
 * Derives a collision-safe runtime namespace for plugin routes, RBAC permissions,
 * capabilities, public config keys, and Admin widget IDs.
 *
 * - Preserves npm scope (`@acme/zay-plugin-stripe` -> `acme-stripe`).
 * - Appends a short deterministic SHA-256 suffix when non-canonical separators
 *   (`_`, `.`, `~`, `--`) collapse during slug normalization so
 *   `zay-plugin-gift_card` and `zay-plugin-gift-card` never collide.
 * - Prefixes `plugin-` when the result matches a namespace reserved by `@zay/core`
 *   (`zay-plugin-orders` -> `plugin-orders`; list owned by `@zay/utils`), which
 *   `PluginLoader` would otherwise reject.
 */
export function derivePluginNamespace(packageName: string, slug: string): string {
  const scopeInfo = extractScopeInfo(packageName);
  const unscoped = packageName.includes("/")
    ? packageName.slice(packageName.indexOf("/") + 1)
    : packageName;
  const strippedUnscoped = unscoped.replace(/^zay-plugin-/, "");

  const baseNamespace = scopeInfo ? `${scopeInfo.cleaned}-${slug}` : slug;
  const hasNonCanonicalSlug = strippedUnscoped.toLowerCase() !== slug;
  const hasNonCanonicalScope =
    scopeInfo !== null && scopeInfo.raw.toLowerCase() !== scopeInfo.cleaned;

  if (!hasNonCanonicalSlug && !hasNonCanonicalScope) {
    return avoidReservedNamespace(baseNamespace);
  }

  const hashSuffix = createHash("sha256").update(packageName).digest("hex").slice(0, 6);

  return `${baseNamespace}-${hashSuffix}`;
}

function avoidReservedNamespace(namespace: string): string {
  if (isReservedExtensionNamespace(namespace)) {
    return `plugin-${namespace}`;
  }

  return namespace;
}

export const FRAMEWORK_VERSION_RANGE: string = resolveFrameworkVersionRange();

export function renderPluginFiles(opts: PluginTemplateOptions): Record<string, string> {
  const pascalName =
    opts.pascalName ?? opts.camelName.charAt(0).toUpperCase() + opts.camelName.slice(1);
  const runtimeNamespace = derivePluginNamespace(opts.packageName, opts.slug);

  const pkgJson = {
    name: opts.packageName,
    version: "0.1.0",
    type: "module",
    main: "./dist/index.js",
    types: "./dist/index.d.ts",
    exports: {
      ".": {
        types: "./dist/index.d.ts",
        import: "./dist/index.js",
        default: "./dist/index.js",
      },
      "./admin": {
        types: "./dist/admin.d.ts",
        import: "./dist/admin.js",
        default: "./dist/admin.js",
      },
    },
    files: ["dist"],
    scripts: {
      build: "tsup",
      typecheck: "tsc --noEmit",
      test: "vitest run",
    },
    peerDependencies: {
      "@zay/admin-sdk": FRAMEWORK_VERSION_RANGE,
      "@zay/module-sdk": FRAMEWORK_VERSION_RANGE,
      "@zay/types": FRAMEWORK_VERSION_RANGE,
      hono: HONO_VERSION_RANGE,
      react: REACT_VERSION_RANGE,
    },
    devDependencies: {
      "@types/node": "^22.10.5",
      "@types/react": REACT_VERSION_RANGE,
      "@types/react-dom": REACT_VERSION_RANGE,
      "@zay/admin-sdk": FRAMEWORK_VERSION_RANGE,
      "@zay/module-sdk": FRAMEWORK_VERSION_RANGE,
      "@zay/types": FRAMEWORK_VERSION_RANGE,
      hono: HONO_VERSION_RANGE,
      react: REACT_VERSION_RANGE,
      "react-dom": REACT_VERSION_RANGE,
      tsup: "^8.3.5",
      typescript: "^5.7.3",
      vitest: "^3.0.5",
    },
  };

  const vars: Record<string, string> = {
    packageName: opts.packageName,
    slug: opts.slug,
    runtimeNamespace,
    camelName: opts.camelName,
    pascalName,
    frameworkVersionRange: FRAMEWORK_VERSION_RANGE,
  };

  return {
    "AGENTS.md": loadTemplate("AGENTS.md.tmpl", vars),
    "package.json": `${JSON.stringify(pkgJson, null, 2)}\n`,
    "tsconfig.json": loadTemplate("tsconfig.json.tmpl", vars),
    "tsup.config.ts": loadTemplate("tsup.config.ts.tmpl", vars),
    "src/index.ts": loadTemplate("src/index.ts.tmpl", vars),
    "src/admin.tsx": loadTemplate("src/admin.tsx.tmpl", vars),
    [`tests/${opts.slug}.test.ts`]: loadTemplate("tests/plugin.test.ts.tmpl", vars),
  };
}
