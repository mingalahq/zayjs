"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { CustomerAddressDTO, CustomerDTO } from "@zay/types";
import { useForm } from "react-hook-form";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { accountApi } from "../api/account-api";
import { type AddressFormValues, addressSchema } from "../schemas/account-schema";

export function useSaveAddress(options: {
  editingAddress: CustomerAddressDTO | null;
  onSaved?: () => void;
}) {
  const { editingAddress, onSaved } = options;

  return useAppMutation({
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
    invalidateKeys: [storeQueryKeys.account.customerAll(), storeQueryKeys.checkout.customer()],
    successMessage: editingAddress
      ? "Address updated successfully."
      : "Address saved successfully.",
    errorMessage: "Unable to save address.",
    onSuccess: () => {
      onSaved?.();
    },
  });
}

export function useDeleteAddress() {
  return useAppMutation({
    mutationFn: (addressId: string) => accountApi.deleteAddress(addressId),
    invalidateKeys: [storeQueryKeys.account.customerAll(), storeQueryKeys.checkout.customer()],
    successMessage: "Address removed successfully.",
    errorMessage: "Unable to remove address.",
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

  const openNewAddressModal = () => {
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
  };

  const openEditAddressModal = (addr: CustomerAddressDTO) => {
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
  };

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
