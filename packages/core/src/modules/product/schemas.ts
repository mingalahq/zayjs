import { createProductSchema, createProductVariantSchema, priceInputSchema } from "@zay/types";
import { z } from "zod";

export const syncSalesChannelsSchema = z.object({
  add: z.array(z.string().min(1)).optional().default([]),
  remove: z.array(z.string().min(1)).optional().default([]),
});

export const createProductBodySchema = createProductSchema.extend({
  autoCreateInventory: z.boolean().optional(),
});

export const createVariantBodySchema = createProductVariantSchema.extend({
  prices: z.array(priceInputSchema).optional(),
  autoCreateInventory: z.boolean().optional(),
});

export const setTagsSchema = z.object({
  tagIds: z.array(z.string().min(1)),
});

export const linkInventorySchema = z.object({
  inventoryItemId: z.string().min(1),
});

export const importCsvSchema = z.object({
  csv: z
    .string()
    .min(1, "CSV content is required")
    .max(512_000, "CSV payload exceeds maximum allowed size"),
  currencyCode: z.string().length(3).optional().default("usd"),
});
