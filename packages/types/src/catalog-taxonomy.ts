import { z } from "zod";
import { safeMediaUrlSchema } from "./commerce.js";
import { validateDateWindow } from "./date-window.js";

// ============================================================================
// Product Types, Tags, Multi-Image Gallery & Campaigns
// ============================================================================

export interface ProductTypeDTO {
  id: string;
  value: string;
  createdAt: string;
}

export interface ProductTagDTO {
  id: string;
  value: string;
  createdAt: string;
}

export interface ProductImageDTO {
  id: string;
  productId: string;
  url: string;
  alt: string | null;
  rank: number;
  createdAt: string;
}

export type CampaignBudgetType = "spend" | "usage";

export interface CampaignDTO {
  id: string;
  name: string;
  campaignIdentifier: string;
  description: string | null;
  budgetType: CampaignBudgetType;
  budgetLimit: number | null;
  budgetUsed: number;
  currencyCode: string | null;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
}

export type PromotionRuleAttribute =
  | "product_id"
  | "category_id"
  | "customer_group_id"
  | "currency_code";

export interface PromotionRuleDTO {
  id: string;
  promotionId: string;
  attribute: PromotionRuleAttribute;
  operator: "in" | "eq" | "ne";
  values: string[];
}

export const createProductTypeSchema = z.object({
  value: z.string().trim().min(1, "Type value is required").max(80),
});

export const createProductTagSchema = z.object({
  value: z.string().trim().min(1, "Tag value is required").max(80),
});

export const addProductImageSchema = z.object({
  url: safeMediaUrlSchema,
  alt: z.string().trim().max(240).nullable().optional(),
  rank: z.number().int().min(0).optional().default(0),
});

const baseCampaignSchema = z.object({
  name: z.string().trim().min(1, "Campaign name is required"),
  campaignIdentifier: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .transform((v) => v.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"))
    .pipe(
      z
        .string()
        .regex(/^[a-z0-9][a-z0-9_-]*$/, "Campaign identifier must start with a letter or digit"),
    ),
  description: z.string().trim().nullable().optional(),
  budgetType: z.enum(["spend", "usage"]).optional().default("usage"),
  budgetLimit: z.number().int().positive().nullable().optional(),
  currencyCode: z
    .string()
    .trim()
    .length(3)
    .nullable()
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
});

export const createCampaignSchema = baseCampaignSchema.superRefine(validateDateWindow);

export const createPromotionRuleSchema = z.object({
  attribute: z.enum(["product_id", "category_id", "customer_group_id", "currency_code"]),
  operator: z.enum(["in", "eq", "ne"]).optional().default("in"),
  values: z.array(z.string().trim().min(1)).min(1),
});

export type CreateProductTypeInput = z.input<typeof createProductTypeSchema>;
export type CreateProductTagInput = z.input<typeof createProductTagSchema>;
export type AddProductImageInput = z.input<typeof addProductImageSchema>;
export type CreateCampaignInput = z.input<typeof createCampaignSchema>;
export type CreatePromotionRuleInput = z.input<typeof createPromotionRuleSchema>;
