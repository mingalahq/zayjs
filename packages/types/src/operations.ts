import { z } from "zod";

// ============================================================================
// Team Users & Staff Invites
// ============================================================================

export interface StaffUserDTO {
  id: string;
  name: string;
  email: string;
  role: string;
  roles: string[];
  createdAt: string;
}

export interface StaffInviteDTO {
  id: string;
  email: string;
  roleId: string;
  token: string;
  invitedBy: string | null;
  acceptedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export const createInviteSchema = z.object({
  email: z.string().trim().email("Valid email address required"),
  roleId: z.string().trim().min(1, "Role is required"),
});

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(8, "Invite token is required"),
  name: z.string().trim().min(1, "Name is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const updateUserRolesSchema = z.object({
  roleIds: z.array(z.string().trim().min(1)).min(1, "Assign at least one role"),
});

export type CreateInviteInput = z.input<typeof createInviteSchema>;
export type AcceptInviteInput = z.input<typeof acceptInviteSchema>;
export type UpdateUserRolesInput = z.input<typeof updateUserRolesSchema>;

// ============================================================================
// Tax Regions & Tax Rates
// ============================================================================

export type TaxRuleReference = "product" | "product_type" | "product_category";

export interface TaxRateRuleDTO {
  id: string;
  reference: TaxRuleReference;
  referenceId: string;
}

export interface TaxRateDTO {
  id: string;
  taxRegionId: string;
  name: string;
  code: string | null;
  rate: number;
  isDefault: boolean;
  isCombinable: boolean;
  rules: TaxRateRuleDTO[];
  createdAt: string;
}

export interface TaxRegionDTO {
  id: string;
  countryCode: string;
  provinceCode: string | null;
  defaultRate: number;
  isTaxInclusive: boolean;
  providerId: string;
  rates: TaxRateDTO[];
  createdAt: string;
  updatedAt: string;
}

export const taxRateRuleInputSchema = z.object({
  reference: z.enum(["product", "product_type", "product_category"]),
  referenceId: z.string().trim().min(1),
});

export const createTaxRegionSchema = z.object({
  countryCode: z
    .string()
    .trim()
    .length(2, "Use 2-letter ISO country code")
    .transform((v) => v.toLowerCase()),
  provinceCode: z
    .string()
    .trim()
    .max(16)
    .nullable()
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  defaultRate: z.number().min(0).max(100).default(0),
  isTaxInclusive: z.boolean().optional().default(false),
  providerId: z.string().trim().min(1).optional().default("system"),
});

export const updateTaxRegionSchema = z.object({
  defaultRate: z.number().min(0).max(100).optional(),
  isTaxInclusive: z.boolean().optional(),
  providerId: z.string().trim().min(1).optional(),
});

export const createTaxRateSchema = z.object({
  name: z.string().trim().min(1, "Tax rate name is required"),
  code: z.string().trim().max(32).nullable().optional(),
  rate: z.number().min(0).max(100),
  isDefault: z.boolean().optional().default(false),
  isCombinable: z.boolean().optional().default(false),
  rules: z.array(taxRateRuleInputSchema).optional().default([]),
});

export const updateTaxRateSchema = createTaxRateSchema.partial();

export type CreateTaxRegionInput = z.input<typeof createTaxRegionSchema>;
export type UpdateTaxRegionInput = z.input<typeof updateTaxRegionSchema>;
export type CreateTaxRateInput = z.input<typeof createTaxRateSchema>;
export type UpdateTaxRateInput = z.input<typeof updateTaxRateSchema>;

// ============================================================================
// Shipping Profiles, Fulfillment Sets, Service Zones & Shipping Options
// ============================================================================

export type ShippingProfileType = "default" | "custom" | "digital";
export type FulfillmentSetType = "shipping" | "pickup";
export type ShippingOptionPriceType = "flat" | "calculated";

export interface GeoZoneDTO {
  type: "country" | "province";
  countryCode: string;
  provinceCode?: string | null;
}

export interface ShippingProfileDTO {
  id: string;
  name: string;
  type: ShippingProfileType;
  createdAt: string;
}

export interface ShippingOptionDTO {
  id: string;
  serviceZoneId: string;
  shippingProfileId: string | null;
  providerId: string;
  name: string;
  priceType: ShippingOptionPriceType;
  amount: number;
  currencyCode: string;
  minSubtotal: number | null;
  maxSubtotal: number | null;
  isReturn: boolean;
  createdAt: string;
}

export interface ServiceZoneDTO {
  id: string;
  fulfillmentSetId: string;
  name: string;
  geoZones: GeoZoneDTO[];
  shippingOptions: ShippingOptionDTO[];
  createdAt: string;
}

export interface FulfillmentSetDTO {
  id: string;
  name: string;
  type: FulfillmentSetType;
  serviceZones: ServiceZoneDTO[];
  createdAt: string;
}

export const createShippingProfileSchema = z.object({
  name: z.string().trim().min(1, "Profile name is required"),
  type: z.enum(["default", "custom", "digital"]).optional().default("custom"),
});

export const createFulfillmentSetSchema = z.object({
  name: z.string().trim().min(1, "Fulfillment set name is required"),
  type: z.enum(["shipping", "pickup"]).optional().default("shipping"),
});

export const geoZoneSchema = z
  .object({
    type: z.enum(["country", "province"]).default("country"),
    countryCode: z
      .string()
      .trim()
      .length(2)
      .transform((v) => v.toLowerCase()),
    provinceCode: z.string().trim().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "province" && !data.provinceCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["provinceCode"],
        message: "Province code is required for province zones",
      });
    }
  });

export const createServiceZoneSchema = z.object({
  name: z.string().trim().min(1, "Service zone name is required"),
  geoZones: z.array(geoZoneSchema).min(1, "Add at least one country or province"),
});

const baseShippingOptionSchema = z.object({
  serviceZoneId: z.string().trim().min(1, "Service zone is required"),
  shippingProfileId: z.string().trim().nullable().optional(),
  providerId: z.string().trim().min(1).optional().default("flat-rate"),
  name: z.string().trim().min(1, "Option name is required"),
  priceType: z.enum(["flat", "calculated"]).optional().default("flat"),
  amount: z.number().int().min(0),
  currencyCode: z
    .string()
    .trim()
    .length(3)
    .transform((v) => v.toLowerCase()),
  minSubtotal: z.number().int().min(0).nullable().optional(),
  maxSubtotal: z.number().int().min(0).nullable().optional(),
  isReturn: z.boolean().optional().default(false),
});

function validateSubtotalRange(
  data: { minSubtotal?: number | null; maxSubtotal?: number | null },
  ctx: z.RefinementCtx,
): void {
  if (data.minSubtotal != null && data.maxSubtotal != null && data.maxSubtotal < data.minSubtotal) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["maxSubtotal"],
      message: "maxSubtotal must be greater than or equal to minSubtotal",
    });
  }
}

export const createShippingOptionSchema =
  baseShippingOptionSchema.superRefine(validateSubtotalRange);

export const updateShippingOptionSchema = baseShippingOptionSchema
  .omit({ serviceZoneId: true })
  .partial()
  .superRefine(validateSubtotalRange);

export type CreateShippingProfileInput = z.input<typeof createShippingProfileSchema>;
export type CreateFulfillmentSetInput = z.input<typeof createFulfillmentSetSchema>;
export type CreateServiceZoneInput = z.input<typeof createServiceZoneSchema>;
export type CreateShippingOptionInput = z.input<typeof createShippingOptionSchema>;
export type UpdateShippingOptionInput = z.input<typeof updateShippingOptionSchema>;
