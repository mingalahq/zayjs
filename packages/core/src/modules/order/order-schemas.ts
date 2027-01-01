import { z } from "zod";

export const capturePaymentSchema = z.object({
  paymentId: z.string().trim().min(1).optional(),
  amount: z.number().int().positive().optional(),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const guestOrderLookupSchema = z.object({
  orderNumber: z.string().trim().min(1, "Order number is required").max(120),
  email: z.string().trim().email("Valid email address is required").max(320),
});
