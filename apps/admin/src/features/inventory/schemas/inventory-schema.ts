import { z } from "zod";

export const createInventoryItemFormSchema = z
  .object({
    variantId: z.string().optional(),
    title: z.string().trim(),
    sku: z.string().trim(),
    requiresShipping: z.boolean(),
  })
  .refine((v) => v.title.length > 0 || v.sku.length > 0, {
    message: "Provide a title or SKU",
    path: ["title"],
  });

export const stockLevelFormSchema = z.object({
  locationId: z.string().min(1, "Select a stock location"),
  stockedQuantity: z.coerce.number().int().min(0, "Must be 0 or more"),
  incomingQuantity: z.coerce.number().int().min(0, "Must be 0 or more"),
});

export const reservationFormSchema = z.object({
  inventoryItemId: z.string().min(1, "Select an inventory item"),
  locationId: z.string().min(1, "Select a stock location"),
  quantity: z.coerce.number().int().positive("Quantity must be at least 1"),
  description: z.string().trim().optional(),
  allowBackorder: z.boolean(),
});

export type CreateInventoryItemFormValues = z.infer<typeof createInventoryItemFormSchema>;
export type StockLevelFormValues = z.infer<typeof stockLevelFormSchema>;
export type ReservationFormValues = z.infer<typeof reservationFormSchema>;
