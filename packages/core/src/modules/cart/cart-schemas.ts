import { z } from "zod";

export const completeCartSchema = z.object({
  paymentProviderId: z.string().trim().min(1).optional(),
});
