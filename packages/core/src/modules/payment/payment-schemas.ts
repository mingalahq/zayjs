import { z } from "zod";

export const initiatePaymentSessionSchema = z.object({
  providerId: z.string().trim().min(1).optional(),
  metadata: z.record(z.unknown()).optional(),
});
