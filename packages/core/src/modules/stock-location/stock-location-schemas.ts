import { z } from "zod";

export const salesChannelEntrySchema = z.union([
  z.string().min(1),
  z.object({
    salesChannelId: z.string().min(1),
    priority: z.number().int().min(0).optional(),
  }),
]);

export const batchSalesChannelsSchema = z.object({
  add: z.array(salesChannelEntrySchema).optional().default([]),
  remove: z.array(z.string().min(1)).optional().default([]),
});
