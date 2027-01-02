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

export const AUDIT_RESOURCE_TYPES = [
  "price_list",
  "product",
  "role",
  "api_key",
  "order",
  "store",
  "user",
  "invite",
  "webhook",
  "promotion",
  "draft_order",
  "inventory",
] as const;

export const listAuditLogsQuerySchema = z.object({
  resource_type: z.enum(AUDIT_RESOURCE_TYPES).optional(),
  resource_id: z.string().min(1).optional(),
  actor_id: z.string().min(1).optional(),
  action: z.string().min(1).optional(),
  q: z.string().optional(),
  created_after: z.string().optional(),
  created_before: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  offset: z.coerce.number().int().min(0).optional().default(0),
});
