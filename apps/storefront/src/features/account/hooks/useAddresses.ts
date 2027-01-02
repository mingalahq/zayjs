"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { CustomerAddressDTO, CustomerDTO } from "@zay/types";
import { useForm } from "react-hook-form";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { accountApi } from "../api/account-api";
import {
  buildAddressPayload,
  buildNewAddressFormValues,
  DEFAULT_ADDRESS_VALUES,
  toAddressFormValues,
} from "../lib/account-mappers";
import { type AddressFormValues, addressSchema } from "../schemas/account-schema";

function useSaveAddress(options: {
  editingAddress: CustomerAddressDTO | null;
  onSaved?: () => void;
}) {
  const { editingAddress, onSaved } = options;

  return useAppMutation({
    mutationFn: async (values: AddressFormValues) => {
      const payload = buildAddressPayload(values);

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
    defaultValues: DEFAULT_ADDRESS_VALUES,
  });

  const saveAddressMutation = useSaveAddress({
    editingAddress,
    onSaved: modal.close,
  });

  const openNewAddressModal = () => {
    addressForm.reset(buildNewAddressFormValues(customer));
    modal.open(null);
  };

  const openEditAddressModal = (address: CustomerAddressDTO) => {
    addressForm.reset(toAddressFormValues(address));
    modal.open(address);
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
