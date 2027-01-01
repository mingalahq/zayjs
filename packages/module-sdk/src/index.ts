import {
  type ModuleManifest,
  moduleManifestSchema,
  type PermissionString,
  type RbacPrincipal,
  type RbacServiceLike,
  ZAY_ERROR_CODES,
  type ZayModule,
} from "@zay/types";
import type { z } from "zod";
import { type ResponseContextLike, respond } from "./response/index.js";

export type ModuleRouteContextLike = ResponseContextLike & {
  get(key: "principal"): RbacPrincipal | null | undefined;
};

/** Must match `version` in `package.json` (enforced by `tests/version.test.ts`). */
export const ZAY_MODULE_SDK_VERSION = "0.1.0";

export class ModuleConfigValidationError extends Error {
  readonly code = "MODULE_CONFIG_VALIDATION_ERROR" as const;
  readonly moduleName: string;
  readonly issues: readonly z.ZodIssue[];

  constructor(moduleName: string, issues: readonly z.ZodIssue[]) {
    const details = issues
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    super(`Invalid configuration for module "${moduleName}": ${details}`);
    this.name = "ModuleConfigValidationError";
    this.moduleName = moduleName;
    this.issues = issues;
  }
}

export * from "@zay/types";

/**
 * Derive a deterministic SQL table prefix for a custom business module.
 * Example: `"member-voucher"` -> `"mod_member_voucher_"`,
 * `"@mgl/zay-module-wishlist"` -> `"mod_mgl_zay_module_wishlist_"`.
 *
 * Different names can derive the same prefix (`"@mgl/foo-bar"` and `"@mgl-foo/bar"`). The result
 * names physical tables, so it must stay stable for published modules. Core rejects colliding
 * modules; resolve a collision by setting an explicit `tablePrefix`.
 */
export function deriveModuleTablePrefix(moduleName: string): string {
  const sanitized = moduleName
    .trim()
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!sanitized) {
    return "mod_custom_";
  }

  // `tablePrefix` requires a letter after `mod_`; `zay module create` adds the same "m".
  if (/^[0-9]/.test(sanitized)) {
    return `mod_m${sanitized}_`;
  }

  return `mod_${sanitized}_`;
}

/**
 * Validate a module manifest against the official `@zay/module-sdk` schema.
 */
export function validateModuleManifest(manifest: ModuleManifest): ModuleManifest {
  const parsed = moduleManifestSchema.parse(manifest);
  return {
    ...parsed,
    distribution: parsed.distribution ?? "private",
    tablePrefix: parsed.tablePrefix ?? deriveModuleTablePrefix(parsed.name),
  };
}

/**
 * Validate module options against an optional Zod configuration schema.
 * Produces actionable error messages naming the failing module and field paths.
 */
export function validateModuleConfig<TConfig>(
  schema: z.ZodType<TConfig, z.ZodTypeDef, unknown> | undefined,
  rawConfig: unknown,
  moduleName: string,
): TConfig {
  if (!schema) {
    return (rawConfig ?? {}) as TConfig;
  }

  const parsed = schema.safeParse(rawConfig ?? {});

  if (!parsed.success) {
    throw new ModuleConfigValidationError(moduleName, parsed.error.issues);
  }

  return parsed.data;
}

/**
 * Define a custom ZayJS business module (private or public) using the unified SDK contract.
 * The table prefix comes from `manifest.tablePrefix`, then `database.tablePrefix`, then the name.
 */
export function defineModule<TRouter = unknown, TConfig = Record<string, unknown>>(
  moduleDef: ZayModule<TRouter, TConfig>,
): ZayModule<TRouter, TConfig> {
  const normalizedManifest = validateModuleManifest({
    ...moduleDef.manifest,
    tablePrefix: moduleDef.manifest.tablePrefix ?? moduleDef.database?.tablePrefix,
  });

  return {
    ...moduleDef,
    manifest: normalizedManifest,
  };
}

/**
 * Framework-agnostic RBAC route guard for custom business module Admin routes.
 * Enforces `401` when unauthenticated and `403` when missing `permission`.
 */
export function requireModulePermission(
  rbac: Pick<RbacServiceLike, "hasPermission">,
  permission: PermissionString,
) {
  return async (
    c: ModuleRouteContextLike,
    next: () => Promise<void>,
  ): Promise<Response | undefined> => {
    const principal = c.get("principal");

    if (!principal) {
      return respond.error(c, {
        status: 401,
        code: ZAY_ERROR_CODES.UNAUTHORIZED,
        message: "Authentication required for admin endpoint.",
      });
    }

    if (!rbac.hasPermission(principal, permission)) {
      return respond.error(c, {
        status: 403,
        code: ZAY_ERROR_CODES.FORBIDDEN,
        message: `Missing required permission "${permission}".`,
        details: { requiredPermission: permission },
      });
    }

    await next();
  };
}

export {
  type ApiErrorBody,
  type ApiErrorResponse,
  type ApiListResponse,
  type ApiPaginationMetadata,
  type ApiSuccessResponse,
  buildPaginationMetadata,
  extractRequestId,
  type HttpErrorStatus,
  type HttpSuccessStatus,
  type ListMetadataInput,
  normalizeErrorResponse,
  type RespondErrorInput,
  type ResponseContextLike,
  respond,
} from "./response/index.js";
