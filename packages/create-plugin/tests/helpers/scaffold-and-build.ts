import { execFile } from "node:child_process";
import { mkdir, symlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createPlugin } from "../../src/runner.js";

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PACKAGE_MODULES = join(PACKAGE_ROOT, "node_modules");

const LINKED_PACKAGES = [
  "@zay/types",
  "@zay/module-sdk",
  "@zay/admin-sdk",
  "hono",
  "tsup",
  "react",
  "react-dom",
  "@types/node",
  "@types/react",
  "@types/react-dom",
] as const;

async function runTool(tool: "tsc" | "tsup", args: string[], cwd: string): Promise<void> {
  try {
    await execFileAsync(join(PACKAGE_MODULES, ".bin", tool), args, { cwd });
  } catch (error) {
    const output = error as { stdout?: string; stderr?: string };

    throw new Error(`${tool} failed in ${cwd}:\n${output.stdout ?? ""}\n${output.stderr ?? ""}`, {
      cause: error,
    });
  }
}

/**
 * Scaffolds a plugin with the real CLI code path, links the workspace SDKs the generated
 * `package.json` depends on, then runs the generated `tsc --noEmit` and `tsup` build.
 * Returns the plugin directory containing `dist/index.js` and `dist/admin.js`.
 */
export async function scaffoldAndBuildPlugin(name: string, targetDir: string): Promise<string> {
  await createPlugin({ name, targetDir });

  for (const packageName of LINKED_PACKAGES) {
    const linkPath = join(targetDir, "node_modules", packageName);

    await mkdir(dirname(linkPath), { recursive: true });
    await symlink(join(PACKAGE_MODULES, packageName), linkPath, "dir");
  }

  await runTool("tsc", ["--noEmit", "--project", join(targetDir, "tsconfig.json")], targetDir);
  await runTool("tsup", [], targetDir);

  return targetDir;
}
