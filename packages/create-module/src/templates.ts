import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isReservedExtensionNamespace, renderTemplateString } from "@zay/utils";

export interface ModuleTemplateOptions {
  packageName: string;
  slug: string;
  /** @deprecated Derived automatically from `packageName` and `slug` for SQL safety. */
  snake?: string;
  pascalName: string;
  camelName: string;
  distribution: "private" | "public";
}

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
    `[create-zay-module] Templates directory not found (checked: ${candidates.join(", ")}).`,
  );
}

function loadTemplate(relPath: string, vars: Record<string, string>): string {
  const raw = readFileSync(join(resolveTemplatesRoot(), relPath), "utf8");

  return renderTemplateString(raw, vars);
}

export const FRAMEWORK_VERSION_RANGE: string = resolveFrameworkVersionRange();

function extractScopeSlug(packageName: string): string | null {
  if (!packageName.startsWith("@") || !packageName.includes("/")) {
    return null;
  }

  const rawScope = packageName.slice(1, packageName.indexOf("/"));
  const cleaned = rawScope
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();

  return cleaned || null;
}

/**
 * Derives a collision-safe runtime namespace for routes, permissions, service keys,
 * and admin widget IDs. Scoped packages include their scope prefix so
 * `@acme/zay-module-loyalty` and `@beta/zay-module-loyalty` never collide.
 */
function deriveRuntimeNamespace(packageName: string, slug: string): string {
  const scope = extractScopeSlug(packageName);
  const candidate = scope ? `${scope}-${slug}` : slug;

  if (isReservedExtensionNamespace(candidate)) {
    return `custom-${candidate}`;
  }

  return candidate;
}

/**
 * Converts a namespace slug into a valid SQL identifier segment guaranteed to
 * start with `[a-z]` so `mod_<segment>_` satisfies `moduleManifestSchema`.
 */
function toSqlSafeSnake(namespaceSlug: string): string {
  const cleaned = namespaceSlug
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();

  if (!cleaned) {
    return "custom";
  }

  return /^[0-9]/.test(cleaned) ? `m${cleaned}` : cleaned;
}

export function renderModuleFiles(opts: ModuleTemplateOptions): Record<string, string> {
  const { packageName, slug, pascalName, camelName, distribution } = opts;
  const runtimeNamespace = deriveRuntimeNamespace(packageName, slug);
  const sqlSnake = toSqlSafeSnake(runtimeNamespace);
  const tablePrefix = `mod_${sqlSnake}_`;
  const tableName = `${tablePrefix}records`;

  const pkgJson = {
    name: packageName,
    version: "0.1.0",
    private: distribution === "private",
    type: "module",
    description: `${pascalName} custom business module for ZayJS`,
    main: "./dist/index.js",
    module: "./dist/index.js",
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
    dependencies: {
      "@zay/module-sdk": FRAMEWORK_VERSION_RANGE,
      hono: "^4.6.20",
      zod: "^3.24.2",
    },
    peerDependencies: {
      "@zay/admin-sdk": FRAMEWORK_VERSION_RANGE,
      "drizzle-orm": "^0.38.4",
      react: "^19.0.0",
    },
    devDependencies: {
      "@types/node": "^22.10.5",
      "@types/react": "^19.0.0",
      "@zay/admin-sdk": FRAMEWORK_VERSION_RANGE,
      "drizzle-orm": "^0.38.4",
      react: "^19.0.0",
      tsup: "^8.3.5",
      typescript: "^5.7.3",
      vitest: "^3.0.5",
    },
  };

  const vars: Record<string, string> = {
    packageName,
    slug,
    runtimeNamespace,
    sqlSnake,
    tablePrefix,
    tableName,
    pascalName,
    camelName,
    distribution,
    frameworkVersionRange: FRAMEWORK_VERSION_RANGE,
    resolveTarget: distribution === "private" ? `./src/modules/${slug}` : packageName,
  };

  return {
    "package.json": `${JSON.stringify(pkgJson, null, 2)}\n`,
    "tsconfig.json": loadTemplate("tsconfig.json.tmpl", vars),
    "tsup.config.ts": loadTemplate("tsup.config.ts.tmpl", vars),
    "src/schema.ts": loadTemplate("src/schema.ts.tmpl", vars),
    "src/service.ts": loadTemplate("src/service.ts.tmpl", vars),
    "src/routes.ts": loadTemplate("src/routes.ts.tmpl", vars),
    "src/admin.tsx": loadTemplate("src/admin.tsx.tmpl", vars),
    "src/index.ts": loadTemplate("src/index.ts.tmpl", vars),
    [`tests/${slug}.test.ts`]: loadTemplate("tests/module.test.ts.tmpl", vars),
    "README.md": loadTemplate("README.md.tmpl", vars),
  };
}
