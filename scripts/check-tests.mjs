#!/usr/bin/env node
/**
 * Monorepo Test Classification & CI Wiring Guard for ZayJS
 *
 * Enforces:
 * 1. Zero stray *.spec.ts / *.spec.tsx files across packages, plugins, and apps.
 * 2. Every test file in split-suite packages (packages/core/tests, packages/db/tests)
 *    is explicitly classified under unit/, *.integration.test.ts(x), or *.workflow.test.ts(x).
 * 3. Every workspace package, plugin, or app containing *.test.ts(x) files is wired into
 *    CI test execution (via `test:unit`, `test:integration`, or `test:workflow` scripts
 *    picked up by root `pnpm -r --if-present test:*`, or explicit `--filter <pkg>`).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const WORKSPACE_ROOTS = ["packages", "plugins", "apps"];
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

/** Packages whose tests/ directory is partitioned across test:unit / test:integration / test:workflow. */
const SPLIT_SUITE_PACKAGES = new Set(["@zay/core", "@zay/db"]);

const errors = [];

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) {
    return files;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }

    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      walk(full, files);
    } else {
      files.push(full);
    }
  }

  return files;
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const CI_TEST_TARGETS = ["test:unit", "test:integration", "test:workflow"];
const recursiveTargets = new Set(
  CI_TEST_TARGETS.filter((target) => {
    const script = rootPkg.scripts?.[target] ?? "";

    return script.includes("pnpm -r") && script.includes(target);
  }),
);
const ciTestScripts = CI_TEST_TARGETS.map((target) => rootPkg.scripts?.[target] ?? "").join(" ");

let totalTestFiles = 0;
let checkedPackagesWithTests = 0;

for (const wsRoot of WORKSPACE_ROOTS) {
  const wsDir = path.join(ROOT, wsRoot);

  if (!fs.existsSync(wsDir)) {
    continue;
  }

  for (const entryName of fs.readdirSync(wsDir)) {
    const pkgDir = path.join(wsDir, entryName);

    if (!fs.statSync(pkgDir).isDirectory()) {
      continue;
    }

    const pkgJsonPath = path.join(pkgDir, "package.json");

    if (!fs.existsSync(pkgJsonPath)) {
      continue;
    }

    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    const pkgName = pkgJson.name ?? `${wsRoot}/${entryName}`;

    const allFiles = walk(pkgDir);
    const specFiles = allFiles.filter((f) => /\.spec\.(ts|tsx)$/.test(f));

    for (const spec of specFiles) {
      errors.push(
        `[naming] ${path.relative(ROOT, spec)}: use *.test.ts(x) instead of *.spec.ts(x)`,
      );
    }

    const testFiles = allFiles.filter((f) => /\.test\.(ts|tsx)$/.test(f));

    if (testFiles.length === 0) {
      continue;
    }

    checkedPackagesWithTests++;
    totalTestFiles += testFiles.length;

    // 1. Verify package is wired into root CI test scripts
    const isWiredByRecursion = CI_TEST_TARGETS.some(
      (target) => recursiveTargets.has(target) && Boolean(pkgJson.scripts?.[target]),
    );
    const isWiredByFilter = ciTestScripts.includes(`--filter ${pkgName}`);

    if (!isWiredByRecursion && !isWiredByFilter) {
      errors.push(
        `[unwired] ${pkgName} has ${testFiles.length} test file(s) but defines no test:unit / test:integration / test:workflow script wired into root package.json`,
      );
    }

    // 2. Verify split-suite test classification
    if (SPLIT_SUITE_PACKAGES.has(pkgName)) {
      const testsDir = path.join(pkgDir, "tests");

      for (const file of testFiles) {
        if (!file.startsWith(testsDir + path.sep)) {
          continue;
        }

        const relFromTests = path.relative(testsDir, file).split(path.sep).join("/");
        const isUnit = relFromTests.startsWith("unit/");
        const isIntegration = /\.integration\.test\.(ts|tsx)$/.test(relFromTests);
        const isWorkflow = /\.workflow\.test\.(ts|tsx)$/.test(relFromTests);

        if (!isUnit && !isIntegration && !isWorkflow) {
          errors.push(
            `[unclassified] ${path.relative(ROOT, file)}: place under tests/unit/ or suffix with .integration.test.ts / .workflow.test.ts`,
          );
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`[check:tests] FAILED with ${errors.length} violation(s):\n`);

  for (const err of errors) {
    console.error(`  - ${err}`);
  }

  process.exit(1);
}

console.log(
  `[check:tests] OK: ${checkedPackagesWithTests} packages with ${totalTestFiles} test files verified (all classified and wired into CI).`,
);
