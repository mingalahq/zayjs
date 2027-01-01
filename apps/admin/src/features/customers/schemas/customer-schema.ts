import { z } from "zod";

export const createCustomerFormSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  firstName: z.string().trim().optional(),
  lastName: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  companyName: z.string().trim().optional(),
});

export const editCustomerFormSchema = createCustomerFormSchema.omit({ email: true });

export const customerAddressFormSchema = z.object({
  addressName: z.string().trim().optional(),
  address1: z.string().trim().min(1, "Street address is required"),
  city: z.string().trim().min(1, "City is required"),
  postalCode: z.string().trim().optional(),
  countryCode: z.string().trim().length(2, "Use a 2-letter ISO country code (e.g. us, mm)"),
});

export const customerGroupFormSchema = z.object({
  name: z.string().trim().min(1, "Group name is required"),
});

export type CreateCustomerFormValues = z.infer<typeof createCustomerFormSchema>;
export type EditCustomerFormValues = z.infer<typeof editCustomerFormSchema>;
export type CustomerAddressFormValues = z.infer<typeof customerAddressFormSchema>;
export type CustomerGroupFormValues = z.infer<typeof customerGroupFormSchema>;
