import { z } from "zod";

export const promotionFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "Promo code must be at least 2 characters")
      .transform((v) => v.toUpperCase()),
    valueType: z.enum(["percentage", "fixed"]),
    value: z.coerce.number().int().positive("Discount value must be greater than 0"),
    currencyCode: z.string().trim(),
    status: z.enum(["active", "draft", "inactive"]),
    usageLimit: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= 1),
        "Usage limit must be a whole number of at least 1",
      ),
  })
  .superRefine((data, ctx) => {
    if (data.valueType === "percentage" && data.value > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["value"],
        message: "Percentage discount cannot exceed 100",
      });
    }
  });

export type PromotionFormValues = z.infer<typeof promotionFormSchema>;
