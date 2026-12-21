import { z } from "zod";

export const assignGroupCustomersSchema = z.object({
  add: z.array(z.string().min(1)).default([]),
});
