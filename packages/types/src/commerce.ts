import { z } from "zod";
import { validateDateWindow } from "./date-window.js";

// ============================================================================
// 1. Region & Currency Module
// ============================================================================

export interface CurrencyDTO {
  code: string;
  symbol: string;
  symbolNative: string;
  name: string;
  decimalDigits: number;
}

export interface RegionCountryDTO {
  iso2: string;
  iso3: string;
  name: string;
  displayName: string;
  regionId: string | null;
}

export interface RegionDTO {
  id: string;
  name: string;
  currencyCode: string;
  taxInclusive: boolean;
  automaticTaxes: boolean;
  paymentProviderIds: string[];
  fulfillmentProviderIds: string[];
  countries: RegionCountryDTO[];
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const createRegionSchema = z.object({
  name: z.string().min(1),
  currencyCode: z
    .string()
    .min(3)
    .max(3)
    .transform((v) => v.toLowerCase()),
  taxInclusive: z.boolean().optional().default(false),
  automaticTaxes: z.boolean().optional().default(true),
  paymentProviderIds: z.array(z.string()).optional().default(["manual"]),
  fulfillmentProviderIds: z.array(z.string()).optional().default(["flat-rate"]),
  countries: z
    .array(
      z.object({
        iso2: z
          .string()
          .length(2)
          .transform((v) => v.toLowerCase()),
        iso3: z
          .string()
          .length(3)
          .transform((v) => v.toLowerCase())
          .optional(),
        name: z.string().min(1),
        displayName: z.string().min(1).optional(),
      }),
    )
    .optional()
    .default([]),
  metadata: z.record(z.unknown()).optional(),
});

export const updateRegionSchema = createRegionSchema.partial();

export type CreateRegionInput = z.input<typeof createRegionSchema>;
export type UpdateRegionInput = z.input<typeof updateRegionSchema>;

// ============================================================================
// 2. Sales Channel Module
// ============================================================================

export interface SalesChannelDTO {
  id: string;
  name: string;
  description: string | null;
  isDisabled: boolean;
  isDefault: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const createSalesChannelSchema = z.object({
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  isDisabled: z.boolean().optional().default(false),
  isDefault: z.boolean().optional().default(false),
  metadata: z.record(z.unknown()).optional(),
});

export const updateSalesChannelSchema = createSalesChannelSchema.partial();

export type CreateSalesChannelInput = z.input<typeof createSalesChannelSchema>;
export type UpdateSalesChannelInput = z.input<typeof updateSalesChannelSchema>;

// ============================================================================
// 3. Pricing Module (PriceSet, Price, PriceList)
// ============================================================================

export type PriceListType = "sale" | "override";
export type PriceListStatus = "active" | "draft";

export interface PriceDTO {
  id: string;
  priceSetId: string;
  priceListId: string | null;
  currencyCode: string;
  /** Amount in minor currency units (e.g. 1999 = $19.99) */
  amount: number;
  minQuantity: number | null;
  maxQuantity: number | null;
  rules: Record<string, unknown> | null;
}

export interface PriceSetDTO {
  id: string;
  prices: PriceDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface PriceListDTO {
  id: string;
  title: string;
  description: string | null;
  type: PriceListType;
  status: PriceListStatus;
  startsAt: string | null;
  endsAt: string | null;
  rules: Record<string, unknown> | null;
  prices: PriceDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface PriceContext {
  currencyCode: string;
  quantity?: number;
  regionId?: string | null;
  salesChannelId?: string | null;
  customerId?: string | null;
  customerGroupIds?: string[];
  now?: Date;
}

export interface CalculatedPriceDTO {
  priceSetId: string;
  currencyCode: string;
  calculatedAmount: number | null;
  originalAmount: number | null;
  priceListId: string | null;
  priceListType: PriceListType | null;
}

const basePriceInputSchema = z.object({
  currencyCode: z
    .string()
    .min(3)
    .max(3)
    .transform((v) => v.toLowerCase()),
  amount: z.number().int().nonnegative(),
  minQuantity: z.number().int().positive().nullable().optional(),
  maxQuantity: z.number().int().positive().nullable().optional(),
  rules: z.record(z.unknown()).optional(),
});

function validateQuantityRange(
  data: { minQuantity?: number | null; maxQuantity?: number | null },
  ctx: z.RefinementCtx,
): void {
  if (data.minQuantity != null && data.maxQuantity != null && data.maxQuantity < data.minQuantity) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["maxQuantity"],
      message: "maxQuantity must be greater than or equal to minQuantity",
    });
  }
}

export const priceInputSchema = basePriceInputSchema.superRefine(validateQuantityRange);

const basePriceListSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  type: z.enum(["sale", "override"]).optional().default("sale"),
  status: z.enum(["active", "draft"]).optional().default("active"),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  rules: z.record(z.unknown()).optional(),
  prices: z
    .array(
      basePriceInputSchema
        .extend({
          priceSetId: z.string().min(1),
        })
        .superRefine(validateQuantityRange),
    )
    .optional()
    .default([]),
});

export const createPriceListSchema = basePriceListSchema.superRefine(validateDateWindow);

export const updatePriceListSchema = basePriceListSchema.partial().superRefine(validateDateWindow);

export type PriceInput = z.input<typeof priceInputSchema>;
export type CreatePriceListInput = z.input<typeof createPriceListSchema>;
export type UpdatePriceListInput = z.input<typeof updatePriceListSchema>;

// ============================================================================
// 4. Product Module (Products, Options, Variants, Collections, Categories)
// ============================================================================

export type ProductStatus = "draft" | "proposed" | "published" | "rejected";

export interface ProductCollectionDTO {
  id: string;
  title: string;
  handle: string;
  metadata: Record<string, unknown> | null;
}

export interface ProductCategoryDTO {
  id: string;
  name: string;
  handle: string;
  parentCategoryId: string | null;
  rank: number;
  isActive: boolean;
  isInternal: boolean;
  metadata: Record<string, unknown> | null;
}

export interface ProductOptionDTO {
  id: string;
  productId: string;
  title: string;
  values: string[];
}

export interface ProductVariantDTO {
  id: string;
  productId: string;
  title: string;
  sku: string | null;
  barcode: string | null;
  options: Record<string, string>;
  manageInventory: boolean;
  allowBackorder: boolean;
  variantRank: number;
  metadata: Record<string, unknown> | null;
  calculatedPrice?: CalculatedPriceDTO | null;
}

export interface ProductDTO {
  id: string;
  title: string;
  subtitle: string | null;
  handle: string;
  description: string | null;
  status: ProductStatus;
  thumbnail: string | null;
  collectionId: string | null;
  categoryIds?: string[];
  options: ProductOptionDTO[];
  variants: ProductVariantDTO[];
  salesChannels?: SalesChannelDTO[];
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const createProductVariantSchema = z.object({
  title: z.string().min(1),
  sku: z.string().nullable().optional(),
  barcode: z.string().nullable().optional(),
  options: z.record(z.string()).optional().default({}),
  manageInventory: z.boolean().optional().default(true),
  allowBackorder: z.boolean().optional().default(false),
  variantRank: z.number().int().nonnegative().optional().default(0),
  prices: z.array(priceInputSchema).optional().default([]),
  metadata: z.record(z.unknown()).optional(),
});

export const UNICODE_HANDLE_REGEX =
  /^(?!.*[\p{Lu}\p{Lt}])[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:-[\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u;

const MAX_METADATA_KEYS = 50;
const MAX_METADATA_DEPTH = 4;
const MAX_METADATA_BYTES = 16 * 1024;

function isWithinMetadataDepth(value: unknown, depth: number): boolean {
  if (depth > MAX_METADATA_DEPTH) {
    return false;
  }

  if (value === null || typeof value !== "object") {
    return true;
  }

  if (Array.isArray(value)) {
    return value.every((item) => isWithinMetadataDepth(item, depth + 1));
  }

  return Object.values(value as Record<string, unknown>).every((item) =>
    isWithinMetadataDepth(item, depth + 1),
  );
}

/**
 * Bounded JSONB metadata schema for public/storefront endpoints.
 * Enforces max 50 top-level keys, max nesting depth 4, and max 16 KiB serialized JSON.
 */
export const boundedMetadataSchema = z
  .record(z.unknown())
  .refine((value) => Object.keys(value).length <= MAX_METADATA_KEYS, {
    message: `Metadata must contain at most ${MAX_METADATA_KEYS} keys`,
  })
  .refine((value) => isWithinMetadataDepth(value, 1), {
    message: `Metadata exceeds maximum nesting depth of ${MAX_METADATA_DEPTH}`,
  })
  .refine((value) => JSON.stringify(value).length <= MAX_METADATA_BYTES, {
    message: `Metadata exceeds maximum size of ${MAX_METADATA_BYTES} bytes`,
  });

export function isSafeMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    return false;
  }

  if (
    (trimmed.startsWith("/uploads/") || trimmed.startsWith("/api/zay/uploads/")) &&
    !trimmed.includes("..") &&
    !/\s/.test(trimmed)
  ) {
    return true;
  }

  return /^https?:\/\/[^\s]+$/i.test(trimmed);
}

export const safeMediaUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(2048, "URL is too long")
  .refine(isSafeMediaUrl, {
    message: "URL must use http(s):// or a relative /uploads/ path",
  });

export const createProductSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().nullable().optional(),
  handle: z
    .string()
    .min(1)
    .regex(UNICODE_HANDLE_REGEX, "Handle must be lowercase Unicode kebab-case")
    .optional(),
  description: z.string().nullable().optional(),
  status: z.enum(["draft", "proposed", "published", "rejected"]).optional().default("draft"),
  thumbnail: safeMediaUrlSchema.nullable().optional(),
  collectionId: z.string().nullable().optional(),
  categoryIds: z.array(z.string().min(1)).optional(),
  options: z
    .array(
      z.object({
        title: z.string().min(1),
        values: z.array(z.string().min(1)).default([]),
      }),
    )
    .optional()
    .default([]),
  variants: z.array(createProductVariantSchema).min(1).optional(),
  salesChannelIds: z.array(z.string()).optional().default([]),
  metadata: z.record(z.unknown()).optional(),
});

export const updateProductSchema = z.object({
  title: z.string().min(1).optional(),
  subtitle: z.string().nullable().optional(),
  handle: z
    .string()
    .min(1)
    .regex(UNICODE_HANDLE_REGEX, "Handle must be lowercase Unicode kebab-case")
    .optional(),
  description: z.string().nullable().optional(),
  status: z.enum(["draft", "proposed", "published", "rejected"]).optional(),
  thumbnail: safeMediaUrlSchema.nullable().optional(),
  collectionId: z.string().nullable().optional(),
  categoryIds: z.array(z.string().min(1)).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export type CreateProductVariantInput = z.input<typeof createProductVariantSchema>;
export type CreateProductInput = z.input<typeof createProductSchema>;
export type UpdateProductInput = z.input<typeof updateProductSchema>;
