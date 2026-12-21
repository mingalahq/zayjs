import { z } from "zod";

export const base64UploadSchema = z.object({
  filename: z.string().min(1),
  mimeType: z.string().min(1).default("application/octet-stream"),
  contentBase64: z.string().min(1),
  folder: z.string().optional(),
});

export const syncApiKeyChannelsSchema = z.object({
  add: z.array(z.string().min(1)).optional().default([]),
  remove: z.array(z.string().min(1)).optional().default([]),
});
