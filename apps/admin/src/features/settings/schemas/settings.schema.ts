import { z } from "zod";

export const storeFormSchema = z.object({
  name: z.string().trim().min(1, "Store name is required"),
  defaultCurrencyCode: z.string().trim().length(3, "Select a default currency"),
  supportedCurrencyCodes: z
    .array(z.string().trim().length(3))
    .min(1, "Select at least one currency"),
  defaultRegionId: z.string(),
  defaultSalesChannelId: z.string(),
  defaultLocationId: z.string(),
});

export const regionFormSchema = z.object({
  name: z.string().trim().min(1, "Region name is required"),
  currencyCode: z.string().trim().length(3, "Select a currency"),
  countryCodes: z.array(z.string().trim().length(2)),
  taxInclusive: z.boolean(),
  automaticTaxes: z.boolean(),
});

export const salesChannelFormSchema = z.object({
  name: z.string().trim().min(1, "Channel name is required"),
  description: z.string().trim().optional(),
  isDefault: z.boolean(),
});

export const stockLocationFormSchema = z.object({
  name: z.string().trim().min(1, "Warehouse name is required"),
  address1: z.string().trim().optional(),
  city: z.string().trim().optional(),
  countryCode: z.string().trim(),
});

export const roleFormSchema = z.object({
  name: z.string().trim().min(1, "Role name is required"),
  description: z.string().trim(),
  permissions: z.array(z.string()),
});

export const apiKeyFormSchema = z.object({
  title: z.string().trim().min(1, "API key title is required"),
  type: z.enum(["publishable", "secret"]),
});

export const inviteFormSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  roleId: z.string().min(1, "Select a role"),
});

export const taxRegionFormSchema = z.object({
  countryCode: z.string().trim().length(2, "Use 2-letter ISO code"),
  provinceCode: z.string().trim().max(16).optional(),
  defaultRate: z.coerce.number().min(0).max(100),
  isTaxInclusive: z.boolean(),
});

export const taxRateFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  code: z.string().trim().max(32).optional(),
  rate: z.coerce.number().min(0).max(100),
  isDefault: z.boolean(),
  ruleReference: z.enum(["none", "product", "product_category", "product_type"]),
  ruleReferenceId: z.string().trim().optional(),
});

export const shippingProfileFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  type: z.enum(["default", "custom", "digital"]),
});

export const fulfillmentSetFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  type: z.enum(["shipping", "pickup"]),
  stockLocationId: z.string().optional(),
});

export const serviceZoneFormSchema = z.object({
  name: z.string().trim().min(1, "Zone name is required"),
  countryCodes: z.array(z.string().trim().length(2)).min(1, "Select at least one country"),
});

export const shippingOptionFormSchema = z.object({
  name: z.string().trim().min(1, "Option name is required"),
  amount: z.coerce.number().int().min(0),
  currencyCode: z.string().trim().length(3, "3-letter currency"),
  shippingProfileId: z.string().optional(),
});

export const createWebhookFormSchema = z.object({
  url: z
    .string()
    .trim()
    .url("Enter a valid https:// URL")
    .refine((v) => /^https?:\/\//i.test(v), "URL must start with https:// or http://"),
  description: z.string().trim().max(240).optional(),
  events: z.array(z.string().min(1)).min(1, "Select at least one event"),
});

export const campaignFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  campaignIdentifier: z.string().trim().min(2, "Identifier is required"),
  description: z.string().trim().optional(),
  budgetType: z.enum(["usage", "spend"]),
  budgetLimit: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    z.coerce.number().int().positive("Budget limit must be at least 1").optional(),
  ),
});

export const returnReasonFormSchema = z.object({
  value: z.string().trim().min(1, "Code is required").max(64),
  label: z.string().trim().min(1, "Label is required").max(120),
});

export const refundReasonFormSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(120),
});

export const productTypeFormSchema = z.object({
  value: z.string().trim().min(1, "Type name is required").max(120),
});

export const productTagFormSchema = z.object({
  value: z.string().trim().min(1, "Tag name is required").max(120),
});

export type StoreFormValues = z.infer<typeof storeFormSchema>;
export type RegionFormValues = z.infer<typeof regionFormSchema>;
export type SalesChannelFormValues = z.infer<typeof salesChannelFormSchema>;
export type StockLocationFormValues = z.infer<typeof stockLocationFormSchema>;
export type RoleFormValues = z.infer<typeof roleFormSchema>;
export type ApiKeyFormValues = z.infer<typeof apiKeyFormSchema>;
export type InviteFormValues = z.infer<typeof inviteFormSchema>;
export type TaxRegionFormValues = z.infer<typeof taxRegionFormSchema>;
export type TaxRateFormValues = z.infer<typeof taxRateFormSchema>;
export type ShippingProfileFormValues = z.infer<typeof shippingProfileFormSchema>;
export type FulfillmentSetFormValues = z.infer<typeof fulfillmentSetFormSchema>;
export type ServiceZoneFormValues = z.infer<typeof serviceZoneFormSchema>;
export type ShippingOptionFormValues = z.infer<typeof shippingOptionFormSchema>;
export type CreateWebhookFormValues = z.infer<typeof createWebhookFormSchema>;
export type CampaignFormValues = z.infer<typeof campaignFormSchema>;
export type ReturnReasonFormValues = z.infer<typeof returnReasonFormSchema>;
export type RefundReasonFormValues = z.infer<typeof refundReasonFormSchema>;
export type ProductTypeFormValues = z.infer<typeof productTypeFormSchema>;
export type ProductTagFormValues = z.infer<typeof productTagFormSchema>;
