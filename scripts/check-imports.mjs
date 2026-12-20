#!/usr/bin/env node
/**
 * Monorepo Import Path, Architecture Boundary & Cycle Guard for ZayJS (TypeScript AST-powered)
 *
 * Enforces across packages, plugins, and apps:
 * 1. Zero >= 2-level (../../) relative imports in src/
 *    (except explicitly allowlisted workspace-root config imports).
 * 2. Zero self-package imports (e.g. importing @zay/core from inside @zay/core).
 * 3. Zero cross-package relative imports traversing outside a package root.
 * 4. Zero runtime circular dependencies across packages, plugins, and apps.
 * 5. Strict dependency-direction & layer boundaries (leaf purity, SDK purity,
 *    plugin isolation, zero upward imports from packages to plugins/apps).
 * 6. Internal subpath access control (`@zay/db/internal` -> `@zay/core` only;
 *    `@zay/core/internal` -> `@zay/core` tests only; zero `/src/` or `/dist/` deep imports).
 * 7. Publishable package `exports` manifest validation (no wildcard `./*` or `./src/*` leaks).
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const WORKSPACE_ROOTS = ["packages", "apps", "plugins"];
const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".turbo",
  ".source",
  "build",
  "drizzle",
  "uploads",
]);

/** Explicitly approved relative imports that intentionally cross package roots. */
const ALLOWLIST = new Set(["apps/server/src/index.ts::../../../zay.config.js"]);

/** CLI-only packages that expose `bin` rather than library `exports`. */
const CLI_ONLY_PACKAGES = new Set(["create-zay-app", "create-zay-module", "create-zay-plugin"]);

/** Layer 1 leaf packages: must never depend on any other `@zay/*` package. */
const LEAF_PACKAGES = new Set(["@zay/types", "@zay/config", "@zay/utils", "@zay/ui"]);

/** Layer 2 SDK packages: allowed to depend only on Layer 1 leaf packages. */
const SDK_PACKAGES = new Set(["@zay/module-sdk", "@zay/admin-sdk", "@zay/js-sdk"]);

/** Frontend & docs apps: must never import server/DB packages (`@zay/core`, `@zay/db`). */
const CLIENT_APPS = new Set(["@zay/admin", "@zay/storefront", "@zay/docs"]);

/** Internal subpath allowlist: subpath -> Set of permitted consumer package names. */
const INTERNAL_SUBPATH_CONSUMERS = new Map([
  ["@zay/db/internal", new Set(["@zay/core"])],
  ["@zay/core/internal", new Set()],
]);

const errors = [];

function walkFiles(dir, files = []) {
  if (!fs.existsSync(dir)) {
    return files;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }

    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      walkFiles(full, files);
    } else if (/\.(ts|tsx|mts)$/.test(entry.name)) {
      files.push(full);
    }
  }

  return files;
}

/**
 * Parses static imports, re-exports, type-only imports, and dynamic `import("...")`
 * expressions using the TypeScript Compiler API AST.
 */
function parseImportSpecifiersAst(filePath, content) {
  const scriptKind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    false,
    scriptKind,
  );
  const results = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      let isTypeOnly = Boolean(clause?.isTypeOnly);

      if (
        !isTypeOnly &&
        clause &&
        !clause.name &&
        clause.namedBindings &&
        ts.isNamedImports(clause.namedBindings) &&
        clause.namedBindings.elements.length > 0 &&
        clause.namedBindings.elements.every((el) => el.isTypeOnly)
      ) {
        isTypeOnly = true;
      }

      results.push({ spec: node.moduleSpecifier.text, isTypeOnly });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      let isTypeOnly = Boolean(node.isTypeOnly);

      if (
        !isTypeOnly &&
        node.exportClause &&
        ts.isNamedExports(node.exportClause) &&
        node.exportClause.elements.length > 0 &&
        node.exportClause.elements.every((el) => el.isTypeOnly)
      ) {
        isTypeOnly = true;
      }

      results.push({ spec: node.moduleSpecifier.text, isTypeOnly });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      results.push({ spec: node.arguments[0].text, isTypeOnly: false });
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return results;
}

function resolvePackageImport(pkgDir, pkgImports, spec) {
  if (!pkgImports || !spec.startsWith("#")) {
    return null;
  }

  if (typeof pkgImports[spec] === "string") {
    const candidate = path.resolve(pkgDir, pkgImports[spec]);
    return fs.existsSync(candidate) ? candidate : null;
  }

  for (const [pattern, target] of Object.entries(pkgImports)) {
    if (typeof target !== "string" || !pattern.includes("*")) {
      continue;
    }

    const [prefix, suffix] = pattern.split("*");

    if (spec.startsWith(prefix) && spec.endsWith(suffix)) {
      const wildcard = spec.slice(prefix.length, spec.length - suffix.length);
      const candidate = path.resolve(pkgDir, target.replace("*", wildcard));

      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function resolveFileCandidates(base) {
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  return null;
}

function resolveRelativeFile(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec.replace(/\.js$/, ""));
  return resolveFileCandidates(base);
}

function resolveAppAlias(srcDir, spec) {
  if (!spec.startsWith("@/")) {
    return null;
  }

  const base = path.resolve(srcDir, spec.slice(2).replace(/\.js$/, ""));

  return resolveFileCandidates(base);
}

function getBasePackageName(spec) {
  if (!spec.startsWith("@zay/")) {
    return null;
  }

  const parts = spec.split("/");

  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : spec;
}

function checkRuntimeCycles(pkgDir, pkgName, pkgImports) {
  const srcDir = path.join(pkgDir, "src");

  if (!fs.existsSync(srcDir)) {
    return;
  }

  const files = walkFiles(srcDir).filter((f) => !/\.(test|spec)\.(ts|tsx)$/.test(f));
  const graph = new Map();

  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    const deps = [];

    for (const { spec, isTypeOnly } of parseImportSpecifiersAst(file, content)) {
      if (isTypeOnly) {
        continue;
      }

      let target = null;

      if (spec.startsWith(".")) {
        target = resolveRelativeFile(file, spec);
      } else if (spec.startsWith("#")) {
        target = resolvePackageImport(pkgDir, pkgImports, spec);
      } else if (spec.startsWith("@/")) {
        target = resolveAppAlias(srcDir, spec);
      }

      if (target && target.startsWith(srcDir + path.sep)) {
        deps.push(target);
      }
    }

    graph.set(file, deps);
  }

  const visited = new Set();
  const stack = new Set();
  const seenCycles = new Set();

  function dfs(node, trail) {
    visited.add(node);
    stack.add(node);

    for (const dep of graph.get(node) ?? []) {
      if (!visited.has(dep)) {
        dfs(dep, [...trail, dep]);
      } else if (stack.has(dep)) {
        const idx = trail.indexOf(dep);
        const cycle = trail
          .slice(idx)
          .concat(dep)
          .map((f) => path.relative(srcDir, f))
          .join(" -> ");

        if (!seenCycles.has(cycle)) {
          seenCycles.add(cycle);
          errors.push(`[circular] ${pkgName}: ${cycle}`);
        }
      }
    }

    stack.delete(node);
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      dfs(node, [node]);
    }
  }
}

// First pass: discover all workspace package names by root category
const packageCategory = new Map(); // pkgName -> "packages" | "plugins" | "apps"
const workspaceEntries = [];

for (const root of WORKSPACE_ROOTS) {
  const rootDir = path.join(ROOT, root);

  if (!fs.existsSync(rootDir)) {
    continue;
  }

  for (const dirName of fs.readdirSync(rootDir).sort()) {
    const pkgDir = path.join(rootDir, dirName);

    if (!fs.statSync(pkgDir).isDirectory()) {
      continue;
    }

    const pkgJsonPath = path.join(pkgDir, "package.json");
    let pkgName = `${root}/${dirName}`;
    let pkgJson = null;

    if (fs.existsSync(pkgJsonPath)) {
      try {
        pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
        pkgName = pkgJson.name || pkgName;
      } catch {
        // Ignore malformed package.json
      }
    }

    packageCategory.set(pkgName, root);
    workspaceEntries.push({ root, dirName, pkgDir, pkgName, pkgJson });
  }
}

function validateCrossPackageBoundary(sourcePkg, sourceRoot, targetSpec, location) {
  if (!targetSpec.startsWith("@zay/")) {
    return;
  }

  // Forbid deep internal source/dist path bypasses
  if (/^@zay\/[^/]+\/(src|dist)(\/|$)/.test(targetSpec)) {
    errors.push(
      `[deep-pkg-import] ${location}: "${targetSpec}" bypasses package exports (src/ or dist/)`,
    );

    return;
  }

  // Enforce internal subpath allowlist
  if (INTERNAL_SUBPATH_CONSUMERS.has(targetSpec)) {
    const allowed = INTERNAL_SUBPATH_CONSUMERS.get(targetSpec);

    if (!allowed.has(sourcePkg)) {
      errors.push(
        `[internal-api] ${location}: "${sourcePkg}" is not permitted to import internal entry "${targetSpec}"`,
      );

      return;
    }
  } else if (targetSpec.endsWith("/internal") || targetSpec.includes("/internal/")) {
    errors.push(
      `[internal-api] ${location}: "${sourcePkg}" imports undeclared internal subpath "${targetSpec}"`,
    );

    return;
  }

  const targetPkg = getBasePackageName(targetSpec);

  if (!targetPkg) {
    return;
  }

  const targetRoot = packageCategory.get(targetPkg);

  // packages/* must NEVER depend on apps/* or plugins/*
  if (sourceRoot === "packages" && (targetRoot === "apps" || targetRoot === "plugins")) {
    errors.push(
      `[dep-direction] ${location}: package "${sourcePkg}" cannot depend on ${targetRoot} "${targetPkg}"`,
    );

    return;
  }

  // Leaf packages must remain pure (zero @zay/* dependencies)
  if (LEAF_PACKAGES.has(sourcePkg)) {
    errors.push(
      `[dep-direction] ${location}: leaf package "${sourcePkg}" cannot depend on "${targetPkg}"`,
    );

    return;
  }

  // SDK packages can only depend on Layer 1 leaf packages
  if (SDK_PACKAGES.has(sourcePkg) && !LEAF_PACKAGES.has(targetPkg)) {
    errors.push(
      `[dep-direction] ${location}: SDK package "${sourcePkg}" cannot depend on "${targetPkg}"`,
    );

    return;
  }

  // @zay/db can only depend on Layer 1 leaf packages
  if (sourcePkg === "@zay/db" && !LEAF_PACKAGES.has(targetPkg)) {
    errors.push(`[dep-direction] ${location}: "@zay/db" cannot depend on "${targetPkg}"`);
    return;
  }

  // plugins/* must never depend on apps/* or @zay/core (use @zay/types / @zay/module-sdk)
  if (sourceRoot === "plugins") {
    if (targetRoot === "apps" || targetPkg === "@zay/core") {
      errors.push(
        `[dep-direction] ${location}: plugin "${sourcePkg}" cannot depend on "${targetPkg}" (use @zay/types or @zay/module-sdk)`,
      );

      return;
    }
  }

  // Client/docs apps must never depend on server runtime or database packages
  if (CLIENT_APPS.has(sourcePkg) && (targetPkg === "@zay/core" || targetPkg === "@zay/db")) {
    errors.push(
      `[dep-direction] ${location}: client app "${sourcePkg}" cannot depend on "${targetPkg}"`,
    );
  }
}

function validatePackageExportsManifest(pkgDir, pkgName, root, pkgJson) {
  if (!pkgJson || root === "apps" || CLI_ONLY_PACKAGES.has(pkgName)) {
    return;
  }

  const exportsField = pkgJson.exports;

  if (!exportsField || typeof exportsField !== "object") {
    errors.push(`[pkg-exports] ${pkgName}: missing explicit "exports" map in package.json`);
    return;
  }

  for (const [subpath, target] of Object.entries(exportsField)) {
    if (subpath.includes("*")) {
      errors.push(`[pkg-exports] ${pkgName}: wildcard export "${subpath}" leaks internal files`);
    }

    const serialized = typeof target === "string" ? target : JSON.stringify(target);

    if (serialized.includes("./src/") && !subpath.endsWith(".css")) {
      errors.push(
        `[pkg-exports] ${pkgName}: export "${subpath}" points directly to ./src/ instead of ./dist/`,
      );
    }
  }
}

let checkedPackages = 0;
let checkedFiles = 0;

for (const { root, pkgDir, pkgName, pkgJson } of workspaceEntries) {
  checkedPackages++;
  const pkgImports = pkgJson?.imports || null;

  // Validate package.json exports and declared @zay/* dependencies
  validatePackageExportsManifest(pkgDir, pkgName, root, pkgJson);

  if (pkgJson) {
    const allDeps = {
      ...pkgJson.dependencies,
      ...pkgJson.peerDependencies,
      ...pkgJson.devDependencies,
    };

    for (const depName of Object.keys(allDeps)) {
      if (depName.startsWith("@zay/")) {
        validateCrossPackageBoundary(
          pkgName,
          root,
          depName,
          `${path.relative(ROOT, path.join(pkgDir, "package.json"))}`,
        );
      }
    }
  }

  const srcDir = path.join(pkgDir, "src");
  const srcFiles = walkFiles(srcDir);

  for (const file of srcFiles) {
    checkedFiles++;
    const relFile = path.relative(ROOT, file).split(path.sep).join("/");
    const isTest = /\.(test|spec)\.(ts|tsx)$/.test(file);
    const content = fs.readFileSync(file, "utf8");

    for (const { spec } of parseImportSpecifiersAst(file, content)) {
      if (ALLOWLIST.has(`${relFile}::${spec}`)) {
        continue;
      }

      if (spec === pkgName || spec.startsWith(`${pkgName}/`)) {
        errors.push(`[self-import] ${relFile}: imports own package "${spec}"`);
        continue;
      }

      if (spec.startsWith("@zay/")) {
        validateCrossPackageBoundary(pkgName, root, spec, relFile);
        continue;
      }

      if (!spec.startsWith(".")) {
        continue;
      }

      const resolved = path.resolve(path.dirname(file), spec);

      if (!resolved.startsWith(pkgDir + path.sep) && resolved !== pkgDir) {
        errors.push(`[cross-pkg-relative] ${relFile}: "${spec}" escapes ${pkgName}`);
        continue;
      }

      const ups = (spec.match(/\.\.\//g) || []).length;

      if (!isTest && ups >= 2) {
        errors.push(`[deep-relative] ${relFile}: "${spec}" traverses ${ups} levels`);
      }
    }
  }

  // Also check cross-package boundary violations in tests/ (e.g. apps/plugins importing internals)
  const testsDir = path.join(pkgDir, "tests");

  for (const file of walkFiles(testsDir)) {
    const relFile = path.relative(ROOT, file).split(path.sep).join("/");
    const content = fs.readFileSync(file, "utf8");

    for (const { spec } of parseImportSpecifiersAst(file, content)) {
      if (spec.startsWith("@zay/")) {
        validateCrossPackageBoundary(pkgName, root, spec, relFile);
      }
    }
  }

  // Runtime circular dependency check across packages, plugins, AND apps
  checkRuntimeCycles(pkgDir, pkgName, pkgImports);
}

if (errors.length > 0) {
  console.error(`[check:imports] FAILED with ${errors.length} violation(s):\n`);

  for (const err of errors) {
    console.error(`  - ${err}`);
  }

  process.exit(1);
}

console.log(
  `[check:imports] OK (TS AST): ${checkedPackages} workspace packages/plugins/apps, ${checkedFiles} source files verified (0 boundary violations, 0 internal leaks, 0 deep relative imports, 0 cycles).`,
);
