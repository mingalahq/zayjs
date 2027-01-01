import { z } from "zod";

export const refundOrderFormSchema = z.object({
  amount: z.coerce.number().int().positive("Refund amount must be greater than 0"),
  reason: z.string().trim().optional(),
});

export const draftOrderFormSchema = z.object({
  regionId: z.string().min(1, "Select a region"),
  email: z.string().trim().email("Enter customer email"),
  itemTitle: z.string().trim().min(1, "Enter item title"),
  unitPrice: z.coerce.number().int().min(0),
  quantity: z.coerce.number().int().positive(),
  shippingTotal: z.coerce.number().int().min(0),
  note: z.string().trim().max(400).optional(),
});

export const orderNoteFormSchema = z.object({
  message: z.string().trim().min(1, "Enter a note").max(2000),
});

export const shipFulfillmentFormSchema = z.object({
  trackingNumber: z.string().trim().max(120).optional(),
});

export const receiveReturnFormSchema = z
  .object({
    restock: z.boolean(),
    locationId: z.string(),
  })
  .refine((values) => !values.restock || values.locationId.trim().length > 0, {
    message: "Select a warehouse location to restock items into.",
    path: ["locationId"],
  });

export const createReturnFormSchema = z
  .object({
    quantities: z.record(z.string(), z.number().int().min(0)),
    reason: z.string().trim().max(240).optional(),
  })
  .refine((values) => Object.values(values.quantities).some((qty) => qty > 0), {
    message: "Select at least one item quantity to return.",
    path: ["quantities"],
  });

export const createFulfillmentFormSchema = z
  .object({
    locationId: z.string(),
    quantities: z.record(z.string(), z.number().int().min(0)),
  })
  .refine((values) => Object.values(values.quantities).some((qty) => qty > 0), {
    message: "Select at least one item quantity to ship.",
    path: ["quantities"],
  });

export type RefundOrderFormValues = z.infer<typeof refundOrderFormSchema>;
export type DraftOrderFormValues = z.infer<typeof draftOrderFormSchema>;
export type OrderNoteFormValues = z.infer<typeof orderNoteFormSchema>;
export type ShipFulfillmentFormValues = z.infer<typeof shipFulfillmentFormSchema>;
export type ReceiveReturnFormValues = z.infer<typeof receiveReturnFormSchema>;
export type CreateReturnFormValues = z.infer<typeof createReturnFormSchema>;
export type CreateFulfillmentFormValues = z.infer<typeof createFulfillmentFormSchema>;
