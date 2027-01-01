import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(docsRoot, "../..");
const contentRoot = path.join(docsRoot, "content", "docs");
const srcRoot = path.join(docsRoot, "src");

const PLANNED_PACKAGES = new Set(["@zay/wishlist"]);
const errors = [];

function walk(dir, extFilter) {
  const results = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      results.push(...walk(full, extFilter));
    } else if (!extFilter || extFilter(entry.name)) {
      results.push(full);
    }
  }

  return results;
}

function getModuleExportNames(entryFile) {
  if (!fs.existsSync(entryFile)) {
    return [];
  }

  const program = ts.createProgram([entryFile], {
    allowJs: false,
    skipLibCheck: true,
    jsx: ts.JsxEmit.ReactJSX,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
  });
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(entryFile);

  if (!sourceFile) {
    return [];
  }

  const symbol = checker.getSymbolAtLocation(sourceFile);

  if (!symbol) {
    return [];
  }

  return checker
    .getExportsOfModule(symbol)
    .map((exp) => exp.getName())
    .filter((name) => !name.startsWith("__"));
}

// 1. Collect actual workspace package names and CLI binaries
const workspacePackages = new Set();
const workspaceBins = new Set();
for (const group of ["packages", "plugins", "apps"]) {
  const groupDir = path.join(repoRoot, group);

  if (!fs.existsSync(groupDir)) {
    continue;
  }

  for (const entry of fs.readdirSync(groupDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }

    const pkgPath = path.join(groupDir, entry.name, "package.json");

    if (!fs.existsSync(pkgPath)) {
      continue;
    }

    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));

    if (pkg.name) {
      workspacePackages.add(pkg.name);
    }

    if (pkg.bin && typeof pkg.bin === "object") {
      for (const binName of Object.keys(pkg.bin)) {
        workspaceBins.add(binName);
      }
    }
  }
}

// 2. Validate meta.json entries
for (const metaPath of walk(contentRoot, (n) => n === "meta.json")) {
  const dir = path.dirname(metaPath);
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));

  for (const page of meta.pages ?? []) {
    if (typeof page !== "string" || page.startsWith("---")) {
      continue;
    }

    const asFile = path.join(dir, `${page}.mdx`);
    const asDir = path.join(dir, page);

    if (!fs.existsSync(asFile) && !fs.existsSync(asDir)) {
      errors.push(
        `meta.json entry "${page}" in ${path.relative(docsRoot, metaPath)} has no matching .mdx or directory`,
      );
    }
  }
}

// 3. Collect valid /docs/* routes
const validRoutes = new Set(["/docs"]);
const mdxFiles = walk(contentRoot, (n) => n.endsWith(".mdx"));
for (const mdx of mdxFiles) {
  const rel = path.relative(contentRoot, mdx).replace(/\.mdx$/, "");

  if (rel === "index") {
    validRoutes.add("/docs");
  } else if (rel.endsWith("/index")) {
    validRoutes.add(`/docs/${rel.slice(0, -"/index".length)}`);
  } else {
    validRoutes.add(`/docs/${rel}`);
  }
}

// 4. Validate internal links, package names, and CLI commands
const checkFiles = [...mdxFiles, ...walk(srcRoot, (n) => n.endsWith(".ts") || n.endsWith(".tsx"))];

for (const file of checkFiles) {
  const content = fs.readFileSync(file, "utf8");
  const rel = path.relative(docsRoot, file);

  // Check /docs/... links (in markdown/HTML/TSX)
  for (const match of content.matchAll(/(?:href=["']|\]\()(\/docs(?:\/[a-z0-9-]+)*)/g)) {
    const route = match[1];

    if (!validRoutes.has(route)) {
      errors.push(`Broken internal docs link "${route}" in ${rel}`);
    }
  }

  // Check @zay/* package references in MDX
  if (file.endsWith(".mdx")) {
    for (const match of content.matchAll(/@zay\/[a-z0-9-]+/g)) {
      const pkgName = match[0];

      if (!workspacePackages.has(pkgName) && !PLANNED_PACKAGES.has(pkgName)) {
        errors.push(`Unknown package reference "${pkgName}" in ${rel}`);
      }
    }

    // Check npx create-zay-* CLI invocations
    for (const match of content.matchAll(/npx\s+(create-zay-[a-z0-9-]+)/g)) {
      const binName = match[1];

      if (!workspaceBins.has(binName)) {
        errors.push(`Unknown CLI binary "${binName}" in ${rel}`);
      }
    }
  }
}

// 5. Verify Stability Policy documents key public/developer/extension package exports
const stabilityPath = path.join(contentRoot, "concepts", "stability-policy.mdx");
if (fs.existsSync(stabilityPath)) {
  const stabilityContent = fs.readFileSync(stabilityPath, "utf8");
  const checkedEntryPoints = [
    { label: "@zay/core", file: path.join(repoRoot, "packages/core/src/index.ts") },
    { label: "@zay/db", file: path.join(repoRoot, "packages/db/src/index.ts") },
    { label: "@zay/config", file: path.join(repoRoot, "packages/config/src/index.ts") },
    { label: "@zay/utils", file: path.join(repoRoot, "packages/utils/src/index.ts") },
    {
      label: "@zay/module-sdk",
      file: path.join(repoRoot, "packages/module-sdk/src/index.ts"),
      excludeFile: path.join(repoRoot, "packages/types/src/index.ts"),
    },
    { label: "@zay/js-sdk", file: path.join(repoRoot, "packages/js-sdk/src/index.ts") },
    { label: "@zay/admin-sdk", file: path.join(repoRoot, "packages/admin-sdk/src/index.ts") },
    { label: "@zay/queue-bullmq", file: path.join(repoRoot, "plugins/queue-bullmq/src/index.ts") },
    {
      label: "@zay/types (providers)",
      file: path.join(repoRoot, "packages/types/src/providers.ts"),
      onlyRegex: /(?:Provider|ProviderKind|ProviderMap|ZayProviderBase)$/,
    },
    {
      label: "@zay/types (plugin)",
      file: path.join(repoRoot, "packages/types/src/plugin.ts"),
      onlyRegex: /^(?:definePlugin|defineConfig|ZayPlugin|ZayConfig|ProviderRegistryLike)/,
    },
    {
      label: "@zay/types (module)",
      file: path.join(repoRoot, "packages/types/src/module.ts"),
      onlyRegex: /^(?:ZayModule|AnyZayModule|ModuleManifest|ModuleContext|LoadedModuleSummary)/,
    },
  ];

  for (const spec of checkedEntryPoints) {
    const excluded = spec.excludeFile ? new Set(getModuleExportNames(spec.excludeFile)) : null;
    const exportsList = getModuleExportNames(spec.file);

    for (const expName of exportsList) {
      if (excluded?.has(expName)) {
        continue;
      }

      if (spec.onlyRegex && !spec.onlyRegex.test(expName)) {
        continue;
      }

      // Ignore pure internal DTO/type helper names if not matched; check backticked or plain symbol mention
      const symbolRegex = new RegExp(`\\b${expName}\\b`);

      if (!symbolRegex.test(stabilityContent)) {
        errors.push(
          `Stability Policy is missing documented export "${expName}" from ${spec.label}`,
        );
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`Docs verification failed:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}

console.log(
  `[verify-docs] OK: ${mdxFiles.length} MDX files, ${validRoutes.size} routes, ${workspacePackages.size} workspace packages, and Stability Policy exports verified.`,
);
