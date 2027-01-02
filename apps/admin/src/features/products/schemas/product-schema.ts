import { isValidHandle } from "@zay/utils";
import { z } from "zod";

const kebabOptional = z
  .string()
  .trim()
  .refine((v) => v === "" || isValidHandle(v), {
    message: "Handle must contain letters, numbers, and single hyphens",
  });

const optionalMinorUnitAmount = z
  .string()
  .trim()
  .refine(
    (v) => {
      if (v === "") {
        return true;
      }

      const num = Number(v);

      return Number.isInteger(num) && num >= 0;
    },
    { message: "Must be a whole number 0 or more" },
  );

const optionalThumbnailUrl = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || v.startsWith("/") || /^https?:\/\//i.test(v),
    "Enter a valid http(s):// URL or /uploads/... path",
  )
  .optional();

const currencyPriceMapSchema = z.record(z.string(), optionalMinorUnitAmount);

export const createProductFormSchema = z.object({
  title: z.string().trim().min(1, "Product title is required"),
  subtitle: z.string().trim().optional(),
  description: z.string().trim().optional(),
  thumbnail: optionalThumbnailUrl,
  status: z.enum(["published", "draft"]),
  collectionId: z.string().optional(),
  categoryIds: z.array(z.string()),
  salesChannelIds: z.array(z.string()),
  variantTitle: z.string().trim().min(1, "Variant title is required"),
  sku: z.string().trim().optional(),
  prices: currencyPriceMapSchema,
});

export const editProductFormSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  subtitle: z.string().trim().optional(),
  description: z.string().trim().optional(),
  thumbnail: optionalThumbnailUrl,
  status: z.enum(["draft", "proposed", "published", "rejected"]),
  collectionId: z.string().optional(),
  categoryIds: z.array(z.string()),
});

export const addVariantFormSchema = z.object({
  title: z.string().trim().min(1, "Variant title is required"),
  sku: z.string().trim().optional(),
  prices: currencyPriceMapSchema,
});

export const variantPricesFormSchema = z.object({
  prices: currencyPriceMapSchema,
});

export const collectionFormSchema = z.object({
  title: z.string().trim().min(1, "Collection title is required"),
  handle: kebabOptional,
});

export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, "Category name is required"),
  handle: kebabOptional,
  parentCategoryId: z.string(),
  isActive: z.boolean(),
  isInternal: z.boolean(),
});

export type CreateProductFormValues = z.infer<typeof createProductFormSchema>;
export type EditProductFormValues = z.infer<typeof editProductFormSchema>;
export type AddVariantFormValues = z.infer<typeof addVariantFormSchema>;
export type VariantPricesFormValues = z.infer<typeof variantPricesFormSchema>;
export type CollectionFormValues = z.infer<typeof collectionFormSchema>;
export type CategoryFormValues = z.infer<typeof categoryFormSchema>;
