"use client";

import { IconCheck as Check, IconMapPin as MapPin } from "@tabler/icons-react";
import type { CustomerAddressDTO } from "@zay/types";
import { TruncatedText } from "@/shared/components/TruncatedText";

export function SavedAddressSelector({
  addresses,
  selectedAddressId,
  onSelect,
}: {
  addresses: readonly CustomerAddressDTO[];
  selectedAddressId: string;
  onSelect: (addr: CustomerAddressDTO) => void;
}) {
  if (addresses.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-xs font-medium text-neutral-500">
        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
        Saved addresses
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {addresses.map((addr) => {
          const active = selectedAddressId === addr.id;
          return (
            <button
              key={addr.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(addr)}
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
                  <Check className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
