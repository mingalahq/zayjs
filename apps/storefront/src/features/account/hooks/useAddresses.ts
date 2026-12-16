"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CustomerAddressDTO, CustomerDTO } from "@zay/types";
import { useToast } from "@zay/ui";
import { useForm } from "react-hook-form";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { getErrorMessage } from "@/shared/lib/format";
import { accountApi } from "../api/account.api";
import { type AddressFormValues, addressSchema } from "../schemas/account.schema";

export function useSaveAddress(options: {
  editingAddress: CustomerAddressDTO | null;
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { editingAddress, onSaved } = options;

  return useMutation({
    mutationFn: async (vals: AddressFormValues) => {
      const payload = {
        addressName: vals.addressName || null,
        firstName: vals.firstName || null,
        lastName: vals.lastName || null,
        address1: vals.address1,
        address2: vals.address2 || null,
        city: vals.city,
        province: vals.province || null,
        postalCode: vals.postalCode || null,
        countryCode: vals.countryCode.toLowerCase(),
        phone: vals.phone || null,
        isDefaultShipping: Boolean(vals.isDefaultShipping),
      };

      if (editingAddress) {
        return accountApi.updateAddress(editingAddress.id, payload);
      }

      return accountApi.addAddress(payload);
    },
    onSuccess: () => {
      onSaved?.();
      toast.success(
        editingAddress ? "Address updated successfully." : "Address saved successfully.",
      );
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.account.customerAll() });
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.checkout.customer() });
    },
    onError: (err) =>
      toast.error("Unable to save address.", {
        description: getErrorMessage(err),
      }),
  });
}

export function useDeleteAddress() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: (addressId: string) => accountApi.deleteAddress(addressId),
    onSuccess: () => {
      toast.success("Address removed successfully.");
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.account.customerAll() });
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.checkout.customer() });
    },
    onError: (err) =>
      toast.error("Unable to remove address.", {
        description: getErrorMessage(err),
      }),
  });
}

/** Add/edit address modal: form state, open/close handlers, and save mutation. */
export function useAddressEditor(customer: CustomerDTO | null) {
  const modal = useDisclosure<CustomerAddressDTO | null>();
  const editingAddress = modal.data;

  const addressForm = useForm<AddressFormValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      addressName: "",
      firstName: "",
      lastName: "",
      address1: "",
      address2: "",
      city: "",
      province: "",
      postalCode: "",
      countryCode: "mm",
      phone: "",
      isDefaultShipping: false,
    },
  });

  const saveAddressMutation = useSaveAddress({
    editingAddress,
    onSaved: modal.close,
  });

  function openNewAddressModal() {
    addressForm.reset({
      addressName: "",
      firstName: customer?.firstName ?? "",
      lastName: customer?.lastName ?? "",
      address1: "",
      address2: "",
      city: "",
      province: "",
      postalCode: "",
      countryCode: "mm",
      phone: customer?.phone ?? "",
      isDefaultShipping: (customer?.addresses.length ?? 0) === 0,
    });
    modal.open(null);
  }

  function openEditAddressModal(addr: CustomerAddressDTO) {
    addressForm.reset({
      addressName: addr.addressName ?? "",
      firstName: addr.firstName ?? "",
      lastName: addr.lastName ?? "",
      address1: addr.address1,
      address2: addr.address2 ?? "",
      city: addr.city,
      province: addr.province ?? "",
      postalCode: addr.postalCode ?? "",
      countryCode: addr.countryCode,
      phone: addr.phone ?? "",
      isDefaultShipping: addr.isDefaultShipping,
    });
    modal.open(addr);
  }

  return {
    addressForm,
    addressModalOpen: modal.isOpen,
    setAddressModalOpen: (next: boolean) => {
      if (!next) {
        modal.close();
      }
    },
    editingAddress,
    saveAddressMutation,
    openNewAddressModal,
    openEditAddressModal,
  };
}
