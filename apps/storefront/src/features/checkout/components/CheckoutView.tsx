"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { CustomerAddressDTO } from "@zay/types";
import { Button, Card, EmptyState, Field, Input, Select, Skeleton, Spinner } from "@zay/ui";
import { COUNTRY_OPTIONS } from "@zay/utils";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useCart } from "@/features/cart/hooks/useCart";
import { ROUTES } from "@/shared/constants/routes";
import { formatStorePrice } from "@/shared/lib/format";
import type { StoreShippingOptionDTO } from "../api/checkout-api";
import {
  useCheckoutCustomer,
  usePaymentProviders,
  usePlaceOrder,
  useSelectShippingOption,
  useShippingOptions,
} from "../hooks/useCheckout";
import {
  resolveActivePaymentProviderId,
  resolveDefaultAddress,
  resolveInitialShippingOption,
} from "../lib/checkout-mappers";
import {
  type CheckoutFormValues,
  checkoutFormSchema,
  type PromoCodeFormValues,
  promoCodeFormSchema,
} from "../schemas/checkout-schema";
import { PaymentProvidersSection, ShippingOptionsSection } from "./CheckoutMethodSections";
import { CheckoutOrderSummary } from "./CheckoutOrderSummary";
import { SavedAddressSelector } from "./SavedAddressSelector";

export function CheckoutView() {
  const {
    cart,
    isLoading,
    updateQuantity,
    isUpdatingQuantity,
    applyPromo,
    removePromo,
    isApplyingPromo,
  } = useCart();

  const placeOrderMutation = usePlaceOrder();
  const selectShippingMutation = useSelectShippingOption();
  const { mutate: selectShipping } = selectShippingMutation;

  const [selectedOptionId, setSelectedOptionId] = useState<string>("");
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [selectedPaymentProviderId, setSelectedPaymentProviderId] = useState<string>("");
  const [customerHydrated, setCustomerHydrated] = useState(false);

  const paymentProvidersQuery = usePaymentProviders();
  const paymentProviders = paymentProvidersQuery.data?.payment_providers ?? [];
  const activePaymentProviderId = resolveActivePaymentProviderId(
    selectedPaymentProviderId,
    paymentProviders,
  );

  const checkoutForm = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutFormSchema),
    defaultValues: {
      email: "",
      address1: "",
      city: "",
      countryCode: "",
    },
  });

  const promoForm = useForm<PromoCodeFormValues>({
    resolver: zodResolver(promoCodeFormSchema),
    defaultValues: { code: "" },
  });

  const watchedCountry = checkoutForm.watch("countryCode");

  const customerQuery = useCheckoutCustomer();

  const shippingOptionsQuery = useShippingOptions({
    regionId: cart?.regionId,
    countryCode: watchedCountry,
    subtotal: cart?.subtotal,
    enabled: Boolean(cart && cart.items.length > 0),
  });

  const customer = customerQuery.data ?? null;
  const savedAddresses = customer?.addresses ?? [];
  const shippingOptions = shippingOptionsQuery.data?.shipping_options ?? [];

  useEffect(() => {
    if (!customer || customerHydrated) {
      return;
    }

    const defaultAddress = resolveDefaultAddress(savedAddresses);
    checkoutForm.setValue("email", customer.email);

    if (defaultAddress) {
      setSelectedAddressId(defaultAddress.id);
      checkoutForm.setValue("address1", defaultAddress.address1);
      checkoutForm.setValue("city", defaultAddress.city);
      checkoutForm.setValue("countryCode", defaultAddress.countryCode);
    }

    setCustomerHydrated(true);
  }, [checkoutForm, customer, customerHydrated, savedAddresses]);

  useEffect(() => {
    if (shippingOptions.length === 0) {
      return;
    }

    const existingName = cart?.shippingMethods[0]?.name;
    const matched = resolveInitialShippingOption(shippingOptions, selectedOptionId, existingName);

    if (matched && matched.id !== selectedOptionId) {
      setSelectedOptionId(matched.id);

      if (!existingName || existingName !== matched.name) {
        selectShipping(matched);
      }
    }
  }, [cart?.shippingMethods, selectedOptionId, selectShipping, shippingOptions]);

  const activeShippingOption: StoreShippingOptionDTO | null =
    shippingOptions.find((option) => option.id === selectedOptionId) ?? shippingOptions[0] ?? null;

  const handleApplySavedAddress = (address: CustomerAddressDTO) => {
    setSelectedAddressId(address.id);

    if (customer?.email) {
      checkoutForm.setValue("email", customer.email);
    }

    checkoutForm.setValue("address1", address.address1, { shouldValidate: true });
    checkoutForm.setValue("city", address.city, { shouldValidate: true });
    checkoutForm.setValue("countryCode", address.countryCode, { shouldValidate: true });
  };

  const handleSelectShipping = (option: StoreShippingOptionDTO) => {
    setSelectedOptionId(option.id);
    selectShippingMutation.mutate(option);
  };

  const handleApplyPromo = async (values: PromoCodeFormValues) => {
    try {
      await applyPromo(values.code);
      promoForm.reset({ code: "" });
    } catch {
      // Handled by cart mutation onError toast
    }
  };

  const handlePlaceOrder = (values: CheckoutFormValues) => {
    const matchedAddress = savedAddresses.find((address) => address.id === selectedAddressId);
    const stillMatchesSaved =
      matchedAddress !== undefined &&
      matchedAddress.address1 === values.address1 &&
      matchedAddress.city === values.city &&
      matchedAddress.countryCode === values.countryCode;

    placeOrderMutation.mutate({
      values,
      customerId: customer?.id ?? null,
      shippingAddressExtras: stillMatchesSaved
        ? {
            firstName: matchedAddress.firstName,
            lastName: matchedAddress.lastName,
            address2: matchedAddress.address2,
            province: matchedAddress.province,
            postalCode: matchedAddress.postalCode,
            phone: matchedAddress.phone,
          }
        : undefined,
      shippingOption: activeShippingOption,
      paymentProviderId: activePaymentProviderId,
    });
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 pb-8 pt-4 sm:px-6 sm:pb-12 sm:pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="mt-6 grid items-start gap-6 sm:mt-8 lg:grid-cols-12 lg:gap-10">
          <Card className="space-y-4 lg:col-span-7">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </Card>
          <Card className="space-y-4 lg:col-span-5">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-24 w-full" />
          </Card>
        </div>
      </main>
    );
  }

  if (placeOrderMutation.isSuccess) {
    return (
      <main className="mx-auto max-w-6xl px-4 pb-12 pt-4 sm:px-6 sm:pb-20 sm:pt-4">
        <Card role="status" className="flex flex-col items-center gap-3 py-12 text-center">
          <Spinner size="md" />
          <h1 className="text-base font-semibold text-neutral-950">Order placed</h1>
          <p className="text-sm text-neutral-500">Redirecting to your order confirmation…</p>
        </Card>
      </main>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <main className="mx-auto max-w-6xl px-4 pb-12 pt-4 sm:px-6 sm:pb-20 sm:pt-4">
        <h1 className="sr-only">Checkout</h1>
        <EmptyState
          title="Your bag is empty"
          description="Add items from the catalog before checkout."
          action={
            <Button render={<Link href={ROUTES.catalog} />} nativeButton={false}>
              Browse products
            </Button>
          }
        />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 pt-4 sm:px-6 sm:pb-12 sm:pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl">
          Checkout
        </h1>
        <span className="text-xs text-neutral-500">
          Currency: {cart.currencyCode.toUpperCase()}
        </span>
      </div>

      <div className="mt-6 grid items-start gap-6 sm:mt-8 lg:grid-cols-12 lg:gap-10">
        <form
          onSubmit={checkoutForm.handleSubmit(handlePlaceOrder)}
          className="space-y-6 lg:col-span-7"
          noValidate
        >
          <Card className="space-y-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-950 text-xs font-semibold text-white">
                1
              </span>
              <h2 className="text-base font-semibold text-neutral-950">Shipping address</h2>
            </div>

            <SavedAddressSelector
              addresses={savedAddresses}
              selectedAddressId={selectedAddressId}
              onSelect={handleApplySavedAddress}
            />

            <Field label="Email" required error={checkoutForm.formState.errors.email?.message}>
              <Input type="email" {...checkoutForm.register("email")} />
            </Field>

            <Field
              label="Street address"
              required
              error={checkoutForm.formState.errors.address1?.message}
            >
              <Input {...checkoutForm.register("address1")} />
            </Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="City" required error={checkoutForm.formState.errors.city?.message}>
                <Input {...checkoutForm.register("city")} />
              </Field>
              <Field
                label="Country"
                required
                error={checkoutForm.formState.errors.countryCode?.message}
              >
                <Controller
                  control={checkoutForm.control}
                  name="countryCode"
                  render={({ field }) => (
                    <Select
                      value={(field.value ?? "").toLowerCase()}
                      onValueChange={field.onChange}
                      options={[...COUNTRY_OPTIONS]}
                      placeholder="Select country"
                      invalid={Boolean(checkoutForm.formState.errors.countryCode)}
                    />
                  )}
                />
              </Field>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-950 text-xs font-semibold text-white">
                2
              </span>
              <h2 className="text-base font-semibold text-neutral-950">Shipping method</h2>
            </div>

            <ShippingOptionsSection
              isLoading={shippingOptionsQuery.isLoading}
              isError={shippingOptionsQuery.isError}
              isSelecting={selectShippingMutation.isPending}
              activeOptionId={activeShippingOption?.id}
              options={shippingOptions}
              error={shippingOptionsQuery.error}
              onRetry={() => void shippingOptionsQuery.refetch()}
              onSelect={handleSelectShipping}
            />

            <div className="space-y-2">
              <PaymentProvidersSection
                isError={paymentProvidersQuery.isError}
                activeProviderId={activePaymentProviderId}
                providers={paymentProviders}
                error={paymentProvidersQuery.error}
                onRetry={() => void paymentProvidersQuery.refetch()}
                onSelect={setSelectedPaymentProviderId}
              />
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={placeOrderMutation.isPending || selectShippingMutation.isPending}
              className="mt-2 w-full py-3"
            >
              {placeOrderMutation.isPending
                ? "Placing..."
                : `Pay · ${formatStorePrice(cart.total, cart.currencyCode)}`}
            </Button>
          </Card>
        </form>

        <CheckoutOrderSummary
          cart={cart}
          promoForm={promoForm}
          isApplyingPromo={isApplyingPromo}
          isUpdatingQuantity={isUpdatingQuantity}
          onUpdateQuantity={updateQuantity}
          onApplyPromo={handleApplyPromo}
          onRemovePromo={removePromo}
        />
      </div>
    </main>
  );
}
