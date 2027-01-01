import { z } from "zod";

export const trackOrderSchema = z.object({
  orderNumber: z.string().trim().min(1, "Enter your order number (e.g. #0042)."),
  email: z.string().trim().email("Enter the email address used at checkout."),
});

export type TrackOrderFormValues = z.infer<typeof trackOrderSchema>;
