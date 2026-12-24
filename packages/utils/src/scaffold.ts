/**
 * Shared isomorphic utilities for `create-zay-app`, `create-zay-module`, and
 * `create-zay-plugin` CLI scaffolders.
 */

export const VALID_NPM_PACKAGE_NAME_REGEX =
  /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

export interface CliLogger {
  log: (message: string) => void;
  error: (message: string, ...args: unknown[]) => void;
}

export class NonEmptyTargetDirectoryError extends Error {
  readonly targetDir: string;

  constructor(targetDir: string) {
    super(
      `Target directory "${targetDir}" already exists and is not empty. ` +
        "Choose an empty directory or re-run with --force to overwrite generated files.",
    );
    this.name = "NonEmptyTargetDirectoryError";
    this.targetDir = targetDir;
  }
}

export function toPackageSlug(name: string, stripPrefix?: RegExp): string {
  const unscoped = name.includes("/") ? (name.split("/")[1] ?? name) : name;
  const cleaned = stripPrefix ? unscoped.replace(stripPrefix, "") : unscoped;

  return cleaned
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function toPascalIdentifier(slug: string, numericPrefix = "Mod"): string {
  const joined = slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

  if (!joined) {
    return "Custom";
  }

  return /^[0-9]/.test(joined) ? `${numericPrefix}${joined}` : joined;
}

export function toCamelIdentifier(slug: string, numericPrefix = "Mod"): string {
  const pascal = toPascalIdentifier(slug, numericPrefix);
  return `${pascal.charAt(0).toLowerCase()}${pascal.slice(1)}`;
}

/**
 * Replaces `{{token}}` placeholders in a `.tmpl` template string with exact values.
 */
export function renderTemplateString(raw: string, vars: Record<string, string>): string {
  return raw.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, key: string) => {
    if (Object.hasOwn(vars, key)) {
      return vars[key] ?? "";
    }

    return match;
  });
}

/**
 * Verifies that `targetDir` either does not exist yet, is empty, or `force` is enabled.
 * Accepts an injected `readDir` callback so `@zay/utils` stays strictly isomorphic.
 */
export async function assertDirectoryWritable(
  targetDir: string,
  force: boolean,
  readDir: (dir: string) => Promise<string[]>,
  onNotDirectory: (targetDir: string) => Error,
): Promise<void> {
  try {
    const entries = await readDir(targetDir);

    if (!force && entries.length > 0) {
      throw new NonEmptyTargetDirectoryError(targetDir);
    }
  } catch (error) {
    if (error instanceof NonEmptyTargetDirectoryError) {
      throw error;
    }

    const code = error instanceof Error ? (error as { code?: string }).code : undefined;

    if (code === "ENOENT") {
      return;
    }

    if (code === "ENOTDIR") {
      throw onNotDirectory(targetDir);
    }

    throw error;
  }
}
