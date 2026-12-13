"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { CustomerAddressDTO } from "@zay/types";
import { Badge, Button, Card, EmptyState, Field, Input, Skeleton, Spinner } from "@zay/ui";
import { ArrowLeft, Check, CreditCard, MapPin, Minus, Plus, Tag, Truck, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useCart } from "@/features/cart/hooks/useCart";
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
                  <p className="truncate font-semibold text-neutral-950">{opt.name}</p>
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

  if (isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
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
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-20">
        <Card className="flex flex-col items-center gap-3 py-12 text-center">
          <Spinner size="md" />
          <p className="text-base font-semibold text-neutral-950">Order placed</p>
          <p className="text-sm text-neutral-500">Redirecting to your order confirmation…</p>
        </Card>
      </main>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-20">
        <Card>
          <EmptyState
            title="Your bag is empty"
            description="Add items from the catalog before checkout."
            action={
              <Link href="/#catalog">
                <Button>Browse catalog</Button>
              </Link>
            }
          />
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <Link
        href="/#catalog"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 transition hover:text-neutral-950"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Continue shopping
      </Link>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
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
                        onClick={() => applySavedAddress(addr)}
                        className={`flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-3 text-left text-xs transition ${
                          active
                            ? "border-neutral-950 bg-neutral-50"
                            : "border-neutral-200 hover:border-neutral-400"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-neutral-950">
                            {addr.addressName || addr.address1}
                          </p>
                          <p className="mt-0.5 truncate text-neutral-500">
                            {addr.address1}, {addr.city} ({addr.countryCode.toUpperCase()})
                          </p>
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

            <div className="space-y-2">
              {paymentProviders.length > 1 ? (
                paymentProviders.map((provider) => {
                  const selected = provider.id === activePaymentProviderId;
                  return (
                    <button
                      key={provider.id}
                      type="button"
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
                })
              ) : (
                <div className="flex items-start gap-3 rounded-xl bg-neutral-50 p-3.5">
                  <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-neutral-600" />
                  <div className="text-xs">
                    <p className="font-medium text-neutral-950">
                      {paymentProviders[0]?.displayName ?? "Manual / Cash on delivery"}
                    </p>
                    <p className="mt-0.5 text-neutral-500">
                      Authorized immediately, captured on fulfillment
                    </p>
                  </div>
                </div>
              )}
            </div>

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

        <Card className="space-y-5 lg:sticky lg:top-24 lg:col-span-5">
          <h2 className="text-base font-semibold text-neutral-950">In your bag</h2>

          <div className="divide-y divide-neutral-100">
            {cart.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-[11px] font-semibold text-neutral-600">
                    {item.title.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-neutral-950">{item.title}</p>
                    <p className="text-xs text-neutral-500">
                      {item.variantTitle ?? "Standard"} ·{" "}
                      {formatStorePrice(item.unitPrice, cart.currencyCode)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1 rounded-lg bg-neutral-100 p-0.5">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => void updateQuantity(item.id, item.quantity - 1)}
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-neutral-700 hover:bg-white"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="w-5 text-center text-xs font-semibold tabular-nums">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => void updateQuantity(item.id, item.quantity + 1)}
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-neutral-700 hover:bg-white"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={promoForm.handleSubmit(onApplyPromo)}
            className="flex items-start gap-2 pt-1"
            noValidate
          >
            <div className="flex-1">
              <Input
                {...promoForm.register("code")}
                aria-label="Promo code"
                placeholder="Promo code (e.g. WELCOME10)"
                className="py-2 text-xs uppercase"
              />
              {promoForm.formState.errors.code && (
                <p className="mt-1 text-xs text-rose-600">
                  {promoForm.formState.errors.code.message}
                </p>
              )}
            </div>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={isApplyingPromo || isUpdatingQuantity}
              className="h-9 px-4"
            >
              Apply
            </Button>
          </form>

          {cart.promoCodes.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {cart.promoCodes.map((code) => (
                <Badge key={code} variant="success" className="gap-1.5">
                  <Tag className="h-3 w-3" aria-hidden="true" />
                  <span>{code}</span>
                  <button
                    type="button"
                    disabled={isApplyingPromo}
                    aria-label={`Remove promo code ${code}`}
                    onClick={() => {
                      void removePromo(code).catch(() => {});
                    }}
                    className="ml-0.5 cursor-pointer rounded-full p-0.5 transition hover:bg-emerald-200/70 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </Badge>
              ))}
            </div>
          )}

          <div className="space-y-2 border-t border-neutral-100 pt-4 text-xs text-neutral-600">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">
                {formatStorePrice(cart.subtotal, cart.currencyCode)}
              </span>
            </div>
            {cart.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="tabular-nums">
                  -{formatStorePrice(cart.discountTotal, cart.currencyCode)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span>
                Shipping
                {cart.shippingMethods[0]?.name ? ` (${cart.shippingMethods[0].name})` : ""}
              </span>
              <span className="tabular-nums">
                {cart.shippingTotal === 0
                  ? "Free"
                  : formatStorePrice(cart.shippingTotal, cart.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Tax</span>
              <span className="tabular-nums">
                {formatStorePrice(cart.taxTotal, cart.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between border-t border-neutral-100 pt-3 text-base font-semibold text-neutral-950">
              <span>Total</span>
              <span className="tabular-nums">
                {formatStorePrice(cart.total, cart.currencyCode)}
              </span>
            </div>
          </div>
        </Card>
      </div>
    </main>
  );
}
