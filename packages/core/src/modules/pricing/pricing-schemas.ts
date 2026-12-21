import { z } from "zod";

export const addPriceListPricesSchema = z.object({
  prices: z
    .array(
      z.object({
        priceSetId: z.string().min(1),
        currencyCode: z.string().min(1),
        amount: z.number().int().min(0),
        minQuantity: z.number().int().positive().nullable().optional(),
        maxQuantity: z.number().int().positive().nullable().optional(),
      }),
    )
    .min(1),
});
