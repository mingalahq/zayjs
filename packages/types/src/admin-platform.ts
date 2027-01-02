import { z } from "zod";
import { priceInputSchema, UNICODE_HANDLE_REGEX } from "./commerce.js";
import type { CronJobInfo } from "./events.js";
import type { LoadedModuleSummary, ModuleAdminMetadata, ModuleMigrationPlan } from "./module.js";
import type { PermissionString } from "./rbac.js";
import type { WebhookEndpointDTO } from "./server-enterprise.js";

// ============================================================================
// Pagination & List Filtering
// ============================================================================

export interface PaginationParams {
  q?: string;
  limit: number;
  offset: number;
  status?: string;
  sort?: string;
  direction?: "asc" | "desc";
}

// ============================================================================
// Store Settings Module
// ============================================================================

export interface StoreSettingsDTO {
  id: string;
  name: string;
  defaultCurrencyCode: string;
  supportedCurrencyCodes: string[];
  defaultRegionId: string | null;
  defaultSalesChannelId: string | null;
  defaultLocationId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const updateStoreSchema = z.object({
  name: z.string().min(1).optional(),
  defaultCurrencyCode: z
    .string()
    .length(3)
    .transform((v) => v.toLowerCase())
    .optional(),
  supportedCurrencyCodes: z
    .array(
      z
        .string()
        .length(3)
        .transform((v) => v.toLowerCase()),
    )
    .min(1)
    .optional(),
  defaultRegionId: z.string().nullable().optional(),
  defaultSalesChannelId: z.string().nullable().optional(),
  defaultLocationId: z.string().nullable().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export type UpdateStoreInput = z.input<typeof updateStoreSchema>;

// ============================================================================
// API Keys Module (Publishable & Secret)
// ============================================================================

export type ApiKeyType = "publishable" | "secret";

export interface ApiKeyDTO {
  id: string;
  title: string;
  type: ApiKeyType;
  token: string;
  redacted: string;
  scopes?: string[] | null;
  expiresAt?: string | null;
  createdBy: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const createApiKeySchema = z.object({
  title: z.string().min(1),
  type: z.enum(["publishable", "secret"]).default("publishable"),
  scopes: z.array(z.string().min(1)).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

export type CreateApiKeyInput = z.input<typeof createApiKeySchema>;

// ============================================================================
// Product Collections, Categories & Variant CRUD
// ============================================================================

export const createProductCollectionSchema = z.object({
  title: z.string().min(1),
  handle: z
    .string()
    .min(1)
    .regex(UNICODE_HANDLE_REGEX, "Handle must be lowercase Unicode kebab-case")
    .optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const updateProductCollectionSchema = createProductCollectionSchema.partial();

export const createProductCategorySchema = z.object({
  name: z.string().min(1),
  handle: z
    .string()
    .min(1)
    .regex(UNICODE_HANDLE_REGEX, "Handle must be lowercase Unicode kebab-case")
    .optional(),
  parentCategoryId: z.string().nullable().optional(),
  rank: z.number().int().nonnegative().optional().default(0),
  isActive: z.boolean().optional().default(true),
  isInternal: z.boolean().optional().default(false),
  metadata: z.record(z.unknown()).optional(),
});

export const updateProductCategorySchema = createProductCategorySchema.partial();

export const updateProductVariantSchema = z.object({
  title: z.string().min(1).optional(),
  sku: z.string().nullable().optional(),
  barcode: z.string().nullable().optional(),
  options: z.record(z.string()).optional(),
  manageInventory: z.boolean().optional(),
  allowBackorder: z.boolean().optional(),
  variantRank: z.number().int().nonnegative().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const replaceVariantPricesSchema = z.object({
  prices: z.array(priceInputSchema).min(0),
});

export type CreateProductCollectionInput = z.input<typeof createProductCollectionSchema>;
export type UpdateProductCollectionInput = z.input<typeof updateProductCollectionSchema>;
export type CreateProductCategoryInput = z.input<typeof createProductCategorySchema>;
export type UpdateProductCategoryInput = z.input<typeof updateProductCategorySchema>;
export type ReplaceVariantPricesInput = z.input<typeof replaceVariantPricesSchema>;
export type UpdateProductVariantInput = z.input<typeof updateProductVariantSchema>;

// ============================================================================
// RBAC Role Management
// ============================================================================

const permissionStringSchema = z
  .string()
  .refine(
    (value): value is PermissionString => value === "*" || /^[^\s:]+(:[^\s:]+)+$/.test(value),
    {
      message: 'Permission must be "*" or use the "resource:action" format',
    },
  );

export const createRoleSchema = z.object({
  id: z
    .string()
    .min(2)
    .regex(/^[a-z0-9_-]+$/)
    .optional(),
  name: z.string().min(1),
  description: z.string().optional().default(""),
  permissions: z.array(permissionStringSchema).default([]),
});

export const updateRoleSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  permissions: z.array(permissionStringSchema).optional(),
});

export type CreateRoleInput = z.input<typeof createRoleSchema>;
export type UpdateRoleInput = z.input<typeof updateRoleSchema>;

// ============================================================================
// Staff Audit Log
// ============================================================================

export type AuditActorType = "admin" | "api_key" | "system";

export type AuditResourceType =
  | "price_list"
  | "product"
  | "role"
  | "api_key"
  | "order"
  | "store"
  | "user"
  | "invite"
  | "webhook"
  | "promotion"
  | "draft_order"
  | "inventory";

export interface AuditFieldChange {
  from: unknown;
  to: unknown;
}

export interface AuditLogDiff {
  changes: Record<string, AuditFieldChange>;
  metadata?: Record<string, unknown>;
}

export interface AuditLogDTO {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorType: AuditActorType;
  action: string;
  resourceType: AuditResourceType;
  resourceId: string;
  resourceLabel: string | null;
  diff: AuditLogDiff | null;
  requestId: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
}

export interface CreateAuditLogInput {
  actorId?: string | null;
  actorEmail?: string | null;
  actorType?: AuditActorType;
  action: string;
  resourceType: AuditResourceType;
  resourceId: string;
  resourceLabel?: string | null;
  diff?: AuditLogDiff | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface ListAuditLogsParams {
  resourceType?: AuditResourceType;
  resourceId?: string;
  actorId?: string;
  action?: string;
  q?: string;
  createdAfter?: string;
  createdBefore?: string;
  limit?: number;
  offset?: number;
}

// ============================================================================
// Admin Platform, Kernel Meta & Auth Session DTOs
// ============================================================================

export interface ApiKeyWithChannelsDTO extends ApiKeyDTO {
  salesChannelIds?: string[];
}

export type PublicWebhookDTO = Omit<WebhookEndpointDTO, "secret">;

export interface KernelMetaDTO {
  framework: string;
  version: string;
  persistence: string;
  authEnabled?: boolean;
  distributed?: {
    queueMode: string;
    workerMode: string;
  };
  plugins: Array<{ name: string; version: string }>;
  customModules?: LoadedModuleSummary[];
  moduleMigrationPlans?: ModuleMigrationPlan[];
  providers: Record<string, string[]>;
  permissions: Array<{ key: string; description: string }>;
  roles?: Array<{ id: string; name: string; permissions: string[] }>;
  cronJobs?: CronJobInfo[];
  adminExtensions?: ModuleAdminMetadata[];
  links: Array<{
    name?: string;
    tableName: string;
    left?: { module: string; entity: string };
    right?: { module: string; entity: string };
  }>;
}

export interface AdminAuthUser {
  id: string;
  email: string;
  name?: string;
  role?: string;
  roles?: string[];
}

export interface AdminSessionDTO {
  user: AdminAuthUser;
  roles: string[];
  roleLabel: string;
  permissions: PermissionString[];
}

export interface AdminAuthStatusDTO {
  hasAdmin: boolean;
  authEnabled: boolean;
}

export interface InvitePreviewDTO {
  email: string;
  roleId: string;
  roleName: string;
  expiresAt: string;
}

export interface StoreAuthUser {
  id: string;
  email: string;
  name?: string;
  role?: string;
}
