import type { CustomerAddressDTO } from "@zay/types";
import type { StorePaymentProviderDTO, StoreShippingOptionDTO } from "../api/checkout-api";

export function resolveActivePaymentProviderId(
  selectedProviderId: string,
  providers: readonly StorePaymentProviderDTO[],
): string {
  if (selectedProviderId) {
    return selectedProviderId;
  }

  return providers.find((provider) => provider.isDefault)?.id ?? providers[0]?.id ?? "manual";
}

export function resolveDefaultAddress(
  addresses: readonly CustomerAddressDTO[],
): CustomerAddressDTO | undefined {
  return addresses.find((address) => address.isDefaultShipping) ?? addresses[0];
}

export function resolveInitialShippingOption(
  shippingOptions: readonly StoreShippingOptionDTO[],
  selectedOptionId: string,
  existingShippingMethodName?: string,
): StoreShippingOptionDTO | undefined {
  if (shippingOptions.length === 0) {
    return undefined;
  }

  return (
    shippingOptions.find((option) => option.id === selectedOptionId) ??
    (existingShippingMethodName
      ? shippingOptions.find((option) => option.name === existingShippingMethodName)
      : undefined) ??
    shippingOptions[0]
  );
}
