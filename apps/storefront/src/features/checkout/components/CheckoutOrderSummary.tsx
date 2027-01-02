"use client";

import {
  IconMinus as Minus,
  IconPlus as Plus,
  IconTag as Tag,
  IconX as X,
} from "@tabler/icons-react";
import type { CartDTO } from "@zay/types";
import { Button, Card, Input } from "@zay/ui";
import type { UseFormReturn } from "react-hook-form";
import { TruncatedText } from "@/shared/components/TruncatedText";
import { formatStorePrice, getInitials } from "@/shared/lib/format";
import type { PromoCodeFormValues } from "../schemas/checkout-schema";

interface CheckoutOrderSummaryProps {
  isApplyingPromo: boolean;
  isUpdatingQuantity: boolean;
  cart: CartDTO;
  promoForm: UseFormReturn<PromoCodeFormValues>;
  onUpdateQuantity: (itemId: string, quantity: number) => Promise<void>;
  onApplyPromo: (vals: PromoCodeFormValues) => void | Promise<void>;
  onRemovePromo: (code: string) => Promise<void>;
}

export function CheckoutOrderSummary({
  isApplyingPromo,
  isUpdatingQuantity,
  cart,
  promoForm,
  onUpdateQuantity,
  onApplyPromo,
  onRemovePromo,
}: CheckoutOrderSummaryProps) {
  return (
    <Card className="space-y-5 lg:sticky lg:top-24 lg:col-span-5">
      <h2 className="text-base font-semibold text-neutral-950">In your bag</h2>

      <div className="divide-y divide-neutral-100">
        {cart.items.map((item) => (
          <div key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-[11px] font-semibold text-neutral-600">
                {getInitials(item.title)}
              </div>
              <div className="min-w-0">
                <TruncatedText className="font-medium text-neutral-950">{item.title}</TruncatedText>
                <p className="text-xs text-neutral-500">
                  {item.variantTitle ?? "Standard"} ·{" "}
                  {formatStorePrice(item.unitPrice, cart.currencyCode)}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 rounded-lg bg-neutral-100 p-0.5">
              <button
                type="button"
                aria-label={`Decrease quantity for ${item.title}`}
                onClick={() => void onUpdateQuantity(item.id, item.quantity - 1)}
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-neutral-700 hover:bg-white"
              >
                <Minus className="h-3 w-3" aria-hidden="true" />
              </button>
              <span className="w-5 text-center text-xs font-semibold tabular-nums">
                {item.quantity}
              </span>
              <button
                type="button"
                aria-label={`Increase quantity for ${item.title}`}
                onClick={() => void onUpdateQuantity(item.id, item.quantity + 1)}
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-neutral-700 hover:bg-white"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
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
        <div className="min-w-0 flex-1">
          <Input
            {...promoForm.register("code")}
            aria-label="Promo code"
            aria-describedby={promoForm.formState.errors.code ? "promo-code-error" : undefined}
            invalid={Boolean(promoForm.formState.errors.code)}
            placeholder="Promo code (e.g. WELCOME10)"
            className="py-2 text-xs uppercase"
          />
          {promoForm.formState.errors.code && (
            <p id="promo-code-error" role="alert" className="mt-1 text-xs text-rose-600">
              {promoForm.formState.errors.code.message}
            </p>
          )}
        </div>
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          disabled={isApplyingPromo || isUpdatingQuantity}
          className="h-9 shrink-0 px-4"
        >
          Apply code
        </Button>
      </form>

      {cart.promoCodes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {cart.promoCodes.map((code) => (
            <span
              key={code}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-xs font-medium text-fg-muted"
            >
              <Tag className="h-3 w-3" aria-hidden="true" />
              <span>{code}</span>
              <button
                type="button"
                disabled={isApplyingPromo}
                aria-label={`Remove promo code ${code}`}
                onClick={() => {
                  void onRemovePromo(code).catch((error) => {
                    console.warn("[Checkout] Failed to remove promo code", { code, error });
                  });
                }}
                className="ml-0.5 cursor-pointer rounded-full p-0.5 transition hover:bg-neutral-200/70 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="space-y-2 border-t border-neutral-100 pt-4 text-xs text-neutral-600">
        <div className="flex items-start justify-between gap-3">
          <span>Subtotal</span>
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            {formatStorePrice(cart.subtotal, cart.currencyCode)}
          </span>
        </div>
        {cart.discountTotal > 0 && (
          <div className="flex items-start justify-between gap-3 text-emerald-700">
            <span>Discount</span>
            <span className="shrink-0 whitespace-nowrap tabular-nums">
              -{formatStorePrice(cart.discountTotal, cart.currencyCode)}
            </span>
          </div>
        )}
        <div className="flex items-start justify-between gap-3">
          <span className="min-w-0 break-words">
            Shipping
            {cart.shippingMethods[0]?.name ? ` (${cart.shippingMethods[0].name})` : ""}
          </span>
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            {cart.shippingTotal === 0
              ? "Free"
              : formatStorePrice(cart.shippingTotal, cart.currencyCode)}
          </span>
        </div>
        <div className="flex items-start justify-between gap-3">
          <span>Tax</span>
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            {formatStorePrice(cart.taxTotal, cart.currencyCode)}
          </span>
        </div>
        <div className="flex items-start justify-between gap-3 border-t border-neutral-100 pt-3 text-base font-semibold text-neutral-950">
          <span>Total</span>
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            {formatStorePrice(cart.total, cart.currencyCode)}
          </span>
        </div>
      </div>
    </Card>
  );
}
