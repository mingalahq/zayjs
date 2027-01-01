"use client";

import { useQuery } from "@tanstack/react-query";
import { createIdempotencyKey } from "@zay/js-sdk";
import { formatOrderNumber } from "@zay/utils";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { accountApi } from "@/features/account/api/account-api";
import { useCart } from "@/features/cart/hooks/useCart";
import { ZayApiError } from "@/shared/api/client";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { checkoutApi, type StoreShippingOptionDTO } from "../api/checkout-api";
import { buildCheckoutFingerprint, type CheckoutFormValues } from "../schemas/checkout-schema";

export function useCheckoutCustomer() {
  return useQuery({
    queryKey: storeQueryKeys.checkout.customer(),
    queryFn: accountApi.getCustomerProfile,
  });
}

export function useShippingOptions(params: {
  regionId?: string | null;
  countryCode?: string;
  subtotal?: number;
  enabled: boolean;
}) {
  return useQuery({
    queryKey: storeQueryKeys.checkout.shippingOptions(params),
    queryFn: () =>
      checkoutApi.listShippingOptions({
        regionId: params.regionId ?? undefined,
        countryCode: params.countryCode?.length === 2 ? params.countryCode : undefined,
        subtotal: params.subtotal,
      }),
    enabled: params.enabled,
  });
}

export function usePaymentProviders() {
  return useQuery({
    queryKey: storeQueryKeys.checkout.paymentProviders(),
    queryFn: () => checkoutApi.listPaymentProviders(),
  });
}

export function useSelectShippingOption() {
  const { cartId, syncCart } = useCart();

  return useAppMutation({
    mutationFn: async (option: StoreShippingOptionDTO) => {
      if (!cartId) {
        throw new Error("Your cart is empty");
      }

      const result = await checkoutApi.addShippingMethod(cartId, {
        shippingOptionId: option.id,
        providerId: option.providerId,
        name: option.name,
      });

      return result.cart;
    },
    errorMessage: "Unable to update shipping option.",
    onSuccess: (nextCart) => {
      syncCart(nextCart);
    },
  });
}

export function usePlaceOrder() {
  const router = useRouter();
  const { cart, clearCart } = useCart();
  const pendingKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  return useAppMutation({
    mutationFn: async (vars: {
      values: CheckoutFormValues;
      customerId?: string | null;
      shippingAddressExtras?: {
        firstName?: string | null;
        lastName?: string | null;
        address2?: string | null;
        province?: string | null;
        postalCode?: string | null;
        phone?: string | null;
      };
      shippingOption?: StoreShippingOptionDTO | null;
      paymentProviderId?: string | null;
    }) => {
      if (!cart) {
        throw new Error("Your cart is empty");
      }

      const { values, customerId, shippingAddressExtras, shippingOption, paymentProviderId } = vars;
      const fingerprint = buildCheckoutFingerprint({
        cartId: cart.id,
        updatedAt: cart.updatedAt,
        email: values.email,
        address1: values.address1,
        city: values.city,
        countryCode: values.countryCode,
        shippingOptionId: shippingOption?.id,
        paymentProviderId,
      });

      if (!pendingKeyRef.current || pendingKeyRef.current.fingerprint !== fingerprint) {
        pendingKeyRef.current = {
          fingerprint,
          key: createIdempotencyKey(`checkout_${cart.id}_`),
        };
      }

      await checkoutApi.updateCart(cart.id, {
        email: values.email,
        ...(customerId ? { customerId } : {}),
        shippingAddress: {
          ...shippingAddressExtras,
          address1: values.address1,
          city: values.city,
          countryCode: values.countryCode.toLowerCase(),
        },
      });

      if (shippingOption) {
        await checkoutApi.addShippingMethod(cart.id, {
          shippingOptionId: shippingOption.id,
          providerId: shippingOption.providerId,
          name: shippingOption.name,
        });
      } else if (cart.shippingMethods.length === 0) {
        await checkoutApi.addShippingMethod(cart.id);
      }

      return checkoutApi.completeCart(cart.id, {
        idempotencyKey: pendingKeyRef.current.key,
        paymentProviderId: paymentProviderId ?? undefined,
      });
    },
    invalidateKeys: [storeQueryKeys.account.ordersAll()],
    successMessage: (completed) =>
      `Order ${formatOrderNumber(completed.order.displayId)} placed successfully.`,
    errorMessage: "Unable to complete checkout.",
    onSuccess: (completed) => {
      pendingKeyRef.current = null;
      clearCart();
      const tokenQuery = completed.guest_token
        ? `?token=${encodeURIComponent(completed.guest_token)}`
        : "";
      router.push(`/orders/${completed.order.id}${tokenQuery}`);
    },
    onError: (err) => {
      if (err instanceof ZayApiError && err.status >= 400 && err.status < 500) {
        pendingKeyRef.current = null;
      }
    },
  });
}
