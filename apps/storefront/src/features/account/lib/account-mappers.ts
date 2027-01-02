import type { CustomerAddressDTO, CustomerDTO } from "@zay/types";
import type { AddressFormValues } from "../schemas/account-schema";

export const DEFAULT_ADDRESS_VALUES: AddressFormValues = {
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
};

export function buildNewAddressFormValues(customer: CustomerDTO | null): AddressFormValues {
  return {
    ...DEFAULT_ADDRESS_VALUES,
    firstName: customer?.firstName ?? "",
    lastName: customer?.lastName ?? "",
    phone: customer?.phone ?? "",
    isDefaultShipping: (customer?.addresses.length ?? 0) === 0,
  };
}

export function toAddressFormValues(address: CustomerAddressDTO): AddressFormValues {
  return {
    addressName: address.addressName ?? "",
    firstName: address.firstName ?? "",
    lastName: address.lastName ?? "",
    address1: address.address1,
    address2: address.address2 ?? "",
    city: address.city,
    province: address.province ?? "",
    postalCode: address.postalCode ?? "",
    countryCode: address.countryCode,
    phone: address.phone ?? "",
    isDefaultShipping: address.isDefaultShipping,
  };
}

export function buildAddressPayload(values: AddressFormValues) {
  return {
    addressName: values.addressName || null,
    firstName: values.firstName || null,
    lastName: values.lastName || null,
    address1: values.address1,
    address2: values.address2 || null,
    city: values.city,
    province: values.province || null,
    postalCode: values.postalCode || null,
    countryCode: values.countryCode.toLowerCase(),
    phone: values.phone || null,
    isDefaultShipping: Boolean(values.isDefaultShipping),
  };
}
