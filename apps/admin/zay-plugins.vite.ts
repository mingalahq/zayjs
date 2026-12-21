import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

const VIRTUAL_MODULE_ID = "virtual:zay-admin-extensions";
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_MODULE_ID}`;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

export function extractResolvedSpecifiers(configFilePath: string): string[] {
  if (!existsSync(configFilePath)) {
    return [];
  }

  const raw = readFileSync(configFilePath, "utf8");
  const stripped = stripComments(raw);

  const specifiers = new Set<string>();
  const regex = /\bresolve\s*:\s*["'`]([^"'`]+)["'`]/g;

  for (const match of stripped.matchAll(regex)) {
    const spec = match[1]?.trim();

    if (spec) {
      specifiers.add(spec);
    }
  }

  return Array.from(specifiers);
}

function isLocalSpecifier(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../") || path.isAbsolute(specifier);
}

function resolveLocalAdminEntry(specifier: string, repoRoot: string): string | null {
  const realRoot = existsSync(repoRoot) ? realpathSync(repoRoot) : path.resolve(repoRoot);
  const absDir = path.isAbsolute(specifier)
    ? path.resolve(specifier)
    : path.resolve(repoRoot, specifier);

  const realDir = existsSync(absDir) ? realpathSync(absDir) : absDir;

  if (realDir !== realRoot && !realDir.startsWith(`${realRoot}${path.sep}`)) {
    return null;
  }

  const candidates = [
    path.join(absDir, "src/admin.tsx"),
    path.join(absDir, "src/admin.ts"),
    path.join(absDir, "admin.tsx"),
    path.join(absDir, "admin.ts"),
    path.join(absDir, "dist/admin.js"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      const realCandidate = realpathSync(candidate);

      if (realCandidate.startsWith(`${realRoot}${path.sep}`)) {
        return candidate;
      }
    }
  }

  return null;
}

function hasAdminSubpathExport(specifier: string, repoRoot: string): boolean {
  try {
    const req = createRequire(path.join(repoRoot, "package.json"));

    try {
      req.resolve(`${specifier}/admin`);
      return true;
    } catch {
      const pkgJsonPath = req.resolve(`${specifier}/package.json`);
      const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
        exports?: Record<string, unknown>;
      };

      return Boolean(pkgJson.exports && "./admin" in pkgJson.exports);
    }
  } catch {
    const directPkg = path.join(repoRoot, "node_modules", specifier, "package.json");

    if (!existsSync(directPkg)) {
      return false;
    }

    try {
      const pkgJson = JSON.parse(readFileSync(directPkg, "utf8")) as {
        exports?: Record<string, unknown>;
      };

      return Boolean(pkgJson.exports && "./admin" in pkgJson.exports);
    } catch {
      return false;
    }
  }
}

function discoverLocalExtensionFiles(adminSrcDir: string): string[] {
  const extDir = path.join(adminSrcDir, "extensions");

  if (!existsSync(extDir)) {
    return [];
  }

  return readdirSync(extDir)
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(".d.ts"))
    .sort()
    .map((f) => path.join(extDir, f));
}

export function discoverAdminExtensionTargets(options?: {
  repoRoot?: string;
  adminSrcDir?: string;
}): string[] {
  const repoRoot = options?.repoRoot ?? path.resolve(__dirname, "../..");
  const adminSrcDir = options?.adminSrcDir ?? path.resolve(__dirname, "./src");
  const configFilePath = path.join(repoRoot, "zay.config.ts");

  const targets = new Set<string>();

  for (const specifier of extractResolvedSpecifiers(configFilePath)) {
    if (isLocalSpecifier(specifier)) {
      const localAdmin = resolveLocalAdminEntry(specifier, repoRoot);

      if (localAdmin) {
        targets.add(localAdmin);
      }
    } else if (hasAdminSubpathExport(specifier, repoRoot)) {
      targets.add(`${specifier}/admin`);
    }
  }

  for (const localFile of discoverLocalExtensionFiles(adminSrcDir)) {
    targets.add(localFile);
  }

  return Array.from(targets);
}

/**
 * Vite plugin implementing Admin UI extension auto-discovery for both
 * official plugins and custom business modules (local & package).
 */
export function zayAdminPlugins(options?: { repoRoot?: string; adminSrcDir?: string }): Plugin {
  const repoRoot = options?.repoRoot ?? path.resolve(__dirname, "../..");
  const adminSrcDir = options?.adminSrcDir ?? path.resolve(__dirname, "./src");
  const configFilePath = path.join(repoRoot, "zay.config.ts");

  return {
    name: "zay-admin-plugins",

    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) {
        return RESOLVED_VIRTUAL_ID;
      }

      return null;
    },

    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) {
        return null;
      }

      const pluginImports = discoverAdminExtensionTargets({
        repoRoot,
        adminSrcDir,
      });

      if (pluginImports.length === 0) {
        return "export const discoveredAdminExtensions = [];\n";
      }

      const importLines = pluginImports.map(
        (target, idx) => `import * as ext_${idx} from ${JSON.stringify(target)};`,
      );
      const listItems = pluginImports.map(
        (_target, idx) =>
          `ext_${idx}.default ?? ext_${idx}.adminExtension ?? ext_${idx}.moduleAdminExtension`,
      );

      return [
        ...importLines,
        `export const discoveredAdminExtensions = [${listItems.join(", ")}].filter(Boolean);`,
        "",
      ].join("\n");
    },

    configureServer(server) {
      const extensionsDir = path.resolve(adminSrcDir, "extensions");
      const resolvedConfig = path.resolve(configFilePath);
      const invalidateExtensions = () => {
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);

        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }

        server.ws.send({ type: "full-reload" });
      };

      server.watcher.add([resolvedConfig, extensionsDir]);
      server.watcher.on("change", (changedFile) => {
        if (path.resolve(changedFile) === resolvedConfig) {
          invalidateExtensions();
        }
      });

      for (const event of ["add", "unlink"] as const) {
        server.watcher.on(event, (changedFile) => {
          if (path.resolve(changedFile).startsWith(`${extensionsDir}${path.sep}`)) {
            invalidateExtensions();
          }
        });
      }
    },
  };
}
