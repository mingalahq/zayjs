import { z } from "zod";

export const acceptInviteBodySchema = z.object({
  token: z.string().trim().min(1, "Invite token is required").max(256),
  name: z.string().trim().min(1, "Full name is required").max(200),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});

export const adminSetupSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Enter a valid email"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});
