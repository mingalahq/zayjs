"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconCheck as Check,
  IconCreditCard as CreditCard,
  IconMapPin as MapPin,
  IconTruck as Truck,
} from "@tabler/icons-react";
import type { CustomerAddressDTO } from "@zay/types";
import { Button, Card, EmptyState, Field, Input, Skeleton, Spinner } from "@zay/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useCart } from "@/features/cart/hooks/useCart";
import { QueryErrorState } from "@/shared/components/QueryErrorState";
import { TruncatedText } from "@/shared/components/TruncatedText";
import { formatStorePrice } from "@/shared/lib/format";
import type { StoreShippingOptionDTO } from "../api/checkout.api";
import {
  useCheckoutCustomer,
  usePaymentProviders,
  usePlaceOrder,
  useSelectShippingOption,
  useShippingOptions,
} from "../hooks/useCheckout";
import {
  type CheckoutFormValues,
  checkoutFormSchema,
  type PromoCodeFormValues,
  promoCodeFormSchema,
} from "../schemas/checkout.schema";
import { CheckoutOrderSummary } from "./CheckoutOrderSummary";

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
  const activePaymentProviderId =
    selectedPaymentProviderId ||
    paymentProviders.find((p) => p.isDefault)?.id ||
    paymentProviders[0]?.id ||
    "manual";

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

    const defaultAddr = savedAddresses.find((a) => a.isDefaultShipping) ?? savedAddresses[0];
    checkoutForm.setValue("email", customer.email);

    if (defaultAddr) {
      setSelectedAddressId(defaultAddr.id);
      checkoutForm.setValue("address1", defaultAddr.address1);
      checkoutForm.setValue("city", defaultAddr.city);
      checkoutForm.setValue("countryCode", defaultAddr.countryCode);
    }

    setCustomerHydrated(true);
  }, [checkoutForm, customer, customerHydrated, savedAddresses]);

  useEffect(() => {
    if (shippingOptions.length === 0) {
      return;
    }

    const existingName = cart?.shippingMethods[0]?.name;
    const matched =
      shippingOptions.find((o) => o.id === selectedOptionId) ??
      (existingName ? shippingOptions.find((o) => o.name === existingName) : undefined) ??
      shippingOptions[0];

    if (matched && matched.id !== selectedOptionId) {
      setSelectedOptionId(matched.id);

      if (!existingName || existingName !== matched.name) {
        selectShipping(matched);
      }
    }
  }, [cart?.shippingMethods, selectedOptionId, selectShipping, shippingOptions]);

  const activeShippingOption: StoreShippingOptionDTO | null =
    shippingOptions.find((o) => o.id === selectedOptionId) ?? shippingOptions[0] ?? null;

  function applySavedAddress(addr: CustomerAddressDTO) {
    setSelectedAddressId(addr.id);

    if (customer?.email) {
      checkoutForm.setValue("email", customer.email);
    }

    checkoutForm.setValue("address1", addr.address1, { shouldValidate: true });
    checkoutForm.setValue("city", addr.city, { shouldValidate: true });
    checkoutForm.setValue("countryCode", addr.countryCode, { shouldValidate: true });
  }

  function handleSelectShipping(opt: StoreShippingOptionDTO) {
    setSelectedOptionId(opt.id);
    selectShippingMutation.mutate(opt);
  }

  async function onApplyPromo(vals: PromoCodeFormValues) {
    try {
      await applyPromo(vals.code);
      promoForm.reset({ code: "" });
    } catch {
      // Handled by cart mutation onError toast
    }
  }

  function renderShippingOptions() {
    if (shippingOptionsQuery.isLoading) {
      return (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      );
    }

    if (shippingOptionsQuery.isError) {
      return (
        <QueryErrorState
          compact
          title="Unable to load shipping options"
          error={shippingOptionsQuery.error}
          onRetry={() => void shippingOptionsQuery.refetch()}
        />
      );
    }

    if (shippingOptions.length === 0) {
      return (
        <div className="flex items-start gap-3 rounded-xl bg-neutral-50 p-3.5 text-xs">
          <Truck className="mt-0.5 h-4 w-4 shrink-0 text-neutral-600" />
          <div>
            <p className="font-medium text-neutral-950">Standard delivery</p>
            <p className="mt-0.5 text-neutral-500">Flat-rate shipping applied automatically</p>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        {shippingOptions.map((opt) => {
          const selected = activeShippingOption?.id === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selected}
              disabled={selectShippingMutation.isPending}
              onClick={() => handleSelectShipping(opt)}
              className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition ${
                selected
                  ? "border-neutral-950 bg-neutral-50"
                  : "border-neutral-200 hover:border-neutral-400"
              }`}
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    selected
                      ? "border-neutral-950 bg-neutral-950 text-white"
                      : "border-neutral-300 bg-white"
                  }`}
                >
                  {selected && <Check className="h-2.5 w-2.5" />}
                </span>
                <div className="min-w-0 text-xs">
                  <TruncatedText className="font-semibold text-neutral-950">
                    {opt.name}
                  </TruncatedText>
                  <p className="mt-0.5 text-neutral-500">
                    {opt.estimatedDays
                      ? `Estimated ${opt.estimatedDays} business day(s)`
                      : `Via ${opt.providerId}`}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-neutral-950">
                {opt.amount === 0 ? "Free" : formatStorePrice(opt.amount, opt.currencyCode)}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  function renderPaymentProviders() {
    if (paymentProvidersQuery.isError) {
      return (
        <QueryErrorState
          compact
          title="Unable to load payment methods"
          error={paymentProvidersQuery.error}
          onRetry={() => void paymentProvidersQuery.refetch()}
        />
      );
    }

    if (paymentProviders.length > 1) {
      return paymentProviders.map((provider) => {
        const selected = provider.id === activePaymentProviderId;
        return (
          <button
            key={provider.id}
            type="button"
            aria-pressed={selected}
            onClick={() => setSelectedPaymentProviderId(provider.id)}
            className={`flex w-full items-start gap-3 rounded-xl p-3.5 text-left transition ${
              selected
                ? "bg-neutral-950/5 ring-1 ring-neutral-950"
                : "bg-neutral-50 hover:bg-neutral-100"
            }`}
          >
            <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-neutral-700" />
            <div className="text-xs">
              <p className="font-medium text-neutral-950">{provider.displayName}</p>
              <p className="mt-0.5 text-neutral-500">
                {provider.id === "manual"
                  ? "Authorized immediately, captured on fulfillment"
                  : `Handled by ${provider.id} payment provider`}
              </p>
            </div>
          </button>
        );
      });
    }

    return (
      <div className="flex items-start gap-3 rounded-xl bg-neutral-50 p-3.5">
        <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-neutral-600" />
        <div className="text-xs">
          <p className="font-medium text-neutral-950">
            {paymentProviders[0]?.displayName ?? "Manual / Cash on delivery"}
          </p>
          <p className="mt-0.5 text-neutral-500">Authorized immediately, captured on fulfillment</p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 pb-8 pt-4 sm:px-6 sm:pb-12 sm:pt-4">
        <div className="grid gap-10 lg:grid-cols-12">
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
      <main className="mx-auto max-w-3xl px-4 pb-12 pt-4 sm:px-6 sm:pb-20 sm:pt-4">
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
      <main className="mx-auto max-w-3xl px-4 pb-12 pt-4 sm:px-6 sm:pb-20 sm:pt-4">
        <h1 className="sr-only">Checkout</h1>
        <Card>
          <EmptyState
            title="Your bag is empty"
            description="Add items from the catalog before checkout."
            action={
              <Button render={<Link href="/#catalog" />} nativeButton={false}>
                Browse catalog
              </Button>
            }
          />
        </Card>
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
          onSubmit={checkoutForm.handleSubmit((values) => {
            const matchedAddress = savedAddresses.find((a) => a.id === selectedAddressId);
            placeOrderMutation.mutate({
              values,
              customerId: customer?.id ?? null,
              shippingAddressExtras: matchedAddress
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
          })}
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

            {savedAddresses.length > 0 && (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-neutral-500">
                  <MapPin className="h-3.5 w-3.5" />
                  Saved addresses
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {savedAddresses.map((addr) => {
                    const active = selectedAddressId === addr.id;
                    return (
                      <button
                        key={addr.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => applySavedAddress(addr)}
                        className={`flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-3 text-left text-xs transition ${
                          active
                            ? "border-neutral-950 bg-neutral-50"
                            : "border-neutral-200 hover:border-neutral-400"
                        }`}
                      >
                        <div className="min-w-0">
                          <TruncatedText className="font-semibold text-neutral-950">
                            {addr.addressName || addr.address1}
                          </TruncatedText>
                          <TruncatedText className="mt-0.5 text-neutral-500">
                            {addr.address1}, {addr.city} ({addr.countryCode.toUpperCase()})
                          </TruncatedText>
                        </div>
                        {active && (
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-white">
                            <Check className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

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
                label="Country code (ISO2)"
                required
                error={checkoutForm.formState.errors.countryCode?.message}
              >
                <Input
                  maxLength={2}
                  {...checkoutForm.register("countryCode")}
                  className="uppercase"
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

            {renderShippingOptions()}

            <div className="space-y-2">{renderPaymentProviders()}</div>

            <Button
              type="submit"
              size="lg"
              disabled={placeOrderMutation.isPending || selectShippingMutation.isPending}
              className="mt-2 w-full py-3"
            >
              {placeOrderMutation.isPending
                ? "Placing order..."
                : `Place order · ${formatStorePrice(cart.total, cart.currencyCode)}`}
            </Button>
          </Card>
        </form>

        <CheckoutOrderSummary
          cart={cart}
          promoForm={promoForm}
          isApplyingPromo={isApplyingPromo}
          isUpdatingQuantity={isUpdatingQuantity}
          onUpdateQuantity={updateQuantity}
          onApplyPromo={onApplyPromo}
          onRemovePromo={removePromo}
        />
      </div>
    </main>
  );
}
