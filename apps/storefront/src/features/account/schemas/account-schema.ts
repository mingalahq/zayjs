import { z } from "zod";

export const authSchema = z.object({
  name: z.string().trim().optional(),
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export type AuthFormValues = z.infer<typeof authSchema>;

export const forgotSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
});

export type ForgotFormValues = z.infer<typeof forgotSchema>;

export const profileSchema = z.object({
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  companyName: z.string().trim().max(120).optional(),
});

export type ProfileFormValues = z.infer<typeof profileSchema>;

export const addressSchema = z.object({
  addressName: z.string().trim().max(60).optional(),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  address1: z.string().trim().min(2, "Street address is required"),
  address2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1, "City is required"),
  province: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(24).optional(),
  countryCode: z
    .string()
    .trim()
    .length(2, "Use 2-letter ISO code (e.g. MM, US)")
    .transform((v) => v.toLowerCase()),
  phone: z.string().trim().max(40).optional(),
  isDefaultShipping: z.boolean().optional(),
});

export type AddressFormValues = z.infer<typeof addressSchema>;

export const resetPasswordSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((vals) => vals.password === vals.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;
