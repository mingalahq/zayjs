"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { CustomerDTO } from "@zay/types";
import { useForm } from "react-hook-form";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { accountApi } from "../api/account-api";
import { type ProfileFormValues, profileSchema } from "../schemas/account-schema";

/** Profile form state, hydrated from the loaded customer record. */
export function useProfileForm(customer: CustomerDTO | null) {
  return useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { firstName: "", lastName: "", phone: "", companyName: "" },
    values: customer
      ? {
          firstName: customer.firstName ?? "",
          lastName: customer.lastName ?? "",
          phone: customer.phone ?? "",
          companyName: customer.companyName ?? "",
        }
      : undefined,
    resetOptions: { keepDirtyValues: true },
  });
}

export function useUpdateProfile() {
  return useAppMutation({
    mutationFn: (vals: ProfileFormValues) =>
      accountApi.updateCustomerProfile({
        firstName: vals.firstName || null,
        lastName: vals.lastName || null,
        phone: vals.phone || null,
        companyName: vals.companyName || null,
      }),
    invalidateKeys: [storeQueryKeys.account.customerAll(), storeQueryKeys.checkout.customer()],
    successMessage: "Profile updated successfully.",
    errorMessage: "Unable to update profile.",
  });
}
