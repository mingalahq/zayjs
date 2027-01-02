import type { StorePaymentProviderDTO, StoreShippingOptionDTO } from "@zay/js-sdk";
import { getStoreSdk } from "@/shared/api/client";

export type { StorePaymentProviderDTO, StoreShippingOptionDTO };

export const checkoutApi = {
  updateCart(
    cartId: string,
    payload: {
      email: string;
      customerId?: string | null;
      shippingAddress: {
        firstName?: string | null;
        lastName?: string | null;
        address1: string;
        address2?: string | null;
        city: string;
        province?: string | null;
        postalCode?: string | null;
        countryCode: string;
        phone?: string | null;
      };
    },
  ) {
    return getStoreSdk().store.carts.update(cartId, payload, { cache: "no-store" });
  },

  listShippingOptions(params: { regionId?: string; countryCode?: string; subtotal?: number }) {
    return getStoreSdk().store.shippingOptions.list(params, { cache: "no-store" });
  },

  addShippingMethod(
    cartId: string,
    option?: { shippingOptionId?: string; providerId?: string; name?: string },
  ) {
    return getStoreSdk().store.carts.addShippingMethod(cartId, option, {
      cache: "no-store",
    });
  },

  listPaymentProviders() {
    return getStoreSdk().store.payments.listProviders({ cache: "no-store" });
  },

  initiatePaymentSession(cartId: string, providerId?: string) {
    return getStoreSdk().store.carts.initiatePaymentSession(
      cartId,
      { providerId },
      { cache: "no-store" },
    );
  },

  completeCart(
    cartId: string,
    options: { idempotencyKey?: string; paymentProviderId?: string } = {},
  ) {
    const requestOptions = {
      cache: "no-store" as const,
      idempotencyKey: options.idempotencyKey,
    };

    if (options.paymentProviderId) {
      return getStoreSdk().store.carts.complete(
        cartId,
        { paymentProviderId: options.paymentProviderId },
        requestOptions,
      );
    }

    return getStoreSdk().store.carts.complete(cartId, requestOptions);
  },
};
