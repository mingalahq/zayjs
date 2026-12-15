import { z } from "zod";

export const capturePaymentSchema = z.object({
  paymentId: z.string().trim().min(1).optional(),
  amount: z.number().int().positive().optional(),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
