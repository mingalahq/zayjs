import type {
  CreateCustomerFormValues,
  CustomerAddressFormValues,
  EditCustomerFormValues,
} from "../schemas/customer-schema";

export function buildCreateCustomerPayload(values: CreateCustomerFormValues) {
  return {
    email: values.email,
    firstName: values.firstName || null,
    lastName: values.lastName || null,
    phone: values.phone || null,
    companyName: values.companyName || null,
  };
}

export function buildUpdateCustomerPayload(values: EditCustomerFormValues) {
  return {
    firstName: values.firstName || null,
    lastName: values.lastName || null,
    phone: values.phone || null,
    companyName: values.companyName || null,
  };
}

export function toEditCustomerFormValues(customer: {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  companyName?: string | null;
}): EditCustomerFormValues {
  return {
    firstName: customer.firstName ?? "",
    lastName: customer.lastName ?? "",
    phone: customer.phone ?? "",
    companyName: customer.companyName ?? "",
  };
}

export function buildAddCustomerAddressPayload(
  values: CustomerAddressFormValues,
  isFirstAddress: boolean,
) {
  return {
    addressName: values.addressName || null,
    address1: values.address1,
    city: values.city,
    postalCode: values.postalCode || null,
    countryCode: values.countryCode.toLowerCase(),
    isDefaultShipping: isFirstAddress,
  };
}
