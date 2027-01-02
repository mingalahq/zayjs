"use client";

import {
  IconCheck as Check,
  IconCreditCard as CreditCard,
  IconTruck as Truck,
} from "@tabler/icons-react";
import { Skeleton } from "@zay/ui";
import { QueryErrorState } from "@/shared/components/QueryErrorState";
import { TruncatedText } from "@/shared/components/TruncatedText";
import { formatStorePrice } from "@/shared/lib/format";
import type { StorePaymentProviderDTO, StoreShippingOptionDTO } from "../api/checkout-api";

export function ShippingOptionsSection({
  isLoading,
  isError,
  isSelecting,
  activeOptionId,
  options,
  error,
  onRetry,
  onSelect,
}: {
  isLoading: boolean;
  isError: boolean;
  isSelecting: boolean;
  activeOptionId?: string;
  options: readonly StoreShippingOptionDTO[];
  error: unknown;
  onRetry: () => void;
  onSelect: (option: StoreShippingOptionDTO) => void;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <QueryErrorState
        compact
        title="Unable to load shipping options"
        error={error}
        onRetry={onRetry}
      />
    );
  }

  if (options.length === 0) {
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
      {options.map((option) => {
        const selected = activeOptionId === option.id;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected}
            disabled={isSelecting}
            onClick={() => onSelect(option)}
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
                  {option.name}
                </TruncatedText>
                <p className="mt-0.5 text-neutral-500">
                  {option.estimatedDays
                    ? `Estimated ${option.estimatedDays} business day(s)`
                    : `Via ${option.providerId}`}
                </p>
              </div>
            </div>
            <span className="shrink-0 text-xs font-semibold tabular-nums text-neutral-950">
              {option.amount === 0 ? "Free" : formatStorePrice(option.amount, option.currencyCode)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function PaymentProvidersSection({
  isError,
  activeProviderId,
  providers,
  error,
  onRetry,
  onSelect,
}: {
  isError: boolean;
  activeProviderId: string;
  providers: readonly StorePaymentProviderDTO[];
  error: unknown;
  onRetry: () => void;
  onSelect: (providerId: string) => void;
}) {
  if (isError) {
    return (
      <QueryErrorState
        compact
        title="Unable to load payment methods"
        error={error}
        onRetry={onRetry}
      />
    );
  }

  if (providers.length > 1) {
    return (
      <>
        {providers.map((provider) => {
          const selected = provider.id === activeProviderId;
          return (
            <button
              key={provider.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(provider.id)}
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
        })}
      </>
    );
  }

  return (
    <div className="flex items-start gap-3 rounded-xl bg-neutral-50 p-3.5">
      <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-neutral-600" />
      <div className="text-xs">
        <p className="font-medium text-neutral-950">
          {providers[0]?.displayName ?? "Manual / Cash on delivery"}
        </p>
        <p className="mt-0.5 text-neutral-500">Authorized immediately, captured on fulfillment</p>
      </div>
    </div>
  );
}
