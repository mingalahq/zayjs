"use client";

import { IconGlobe as Globe } from "@tabler/icons-react";
import { STOREFRONT_DEFAULTS } from "@zay/config/client";
import type { RegionDTO } from "@zay/types";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function StorefrontFooter({
  storeName,
  regions,
  activeRegionId,
}: {
  storeName: string;
  regions: RegionDTO[];
  activeRegionId: string | null;
}) {
  const router = useRouter();

  function handleRegionChange(nextRegionId: string) {
    const secureFlag = window.location.protocol === "https:" ? "; Secure" : "";
    // biome-ignore lint/suspicious/noDocumentCookie: synchronous region cookie update before router.refresh() is required across all browsers
    document.cookie = `${STOREFRONT_DEFAULTS.regionCookieName}=${encodeURIComponent(nextRegionId)}; path=/; max-age=31536000; SameSite=Lax${secureFlag}`;
    router.refresh();
  }

  return (
    <footer className="mt-14 border-t border-neutral-200/70 bg-neutral-50/70 sm:mt-20">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
        <div className="grid gap-10 sm:grid-cols-3">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-950">
              {storeName}
            </p>
            <p className="max-w-xs text-xs leading-relaxed text-neutral-500">
              Thoughtfully crafted essentials delivered with reliable shipping and transparent
              pricing.
            </p>
          </div>

          <nav aria-label="Store" className="space-y-2.5">
            <p className="text-xs font-semibold text-neutral-900">Store</p>
            <ul className="space-y-2 text-xs text-neutral-500">
              <li>
                <Link href="/#catalog" className="transition hover:text-neutral-900">
                  All products
                </Link>
              </li>
              <li>
                <Link href="/checkout" className="transition hover:text-neutral-900">
                  Checkout
                </Link>
              </li>
            </ul>
          </nav>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-neutral-900">Customer care</p>
            <ul className="space-y-2 text-xs text-neutral-500">
              <li>30-day straightforward returns</li>
              <li>Cash on delivery &amp; manual invoicing</li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-neutral-200/60 pt-6 text-xs text-neutral-500">
          <p>
            &copy; {new Date().getFullYear()} {storeName}. All rights reserved.
          </p>

          {regions.length > 1 && (
            <label
              htmlFor="storefront-region"
              className="inline-flex max-w-full flex-wrap items-center gap-2 text-xs text-neutral-600"
            >
              <Globe className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              <span className="shrink-0">Shipping to</span>
              <select
                id="storefront-region"
                name="regionId"
                aria-label="Shipping region"
                value={activeRegionId ?? regions[0]?.id ?? ""}
                onChange={(e) => handleRegionChange(e.target.value)}
                className="min-w-0 max-w-full cursor-pointer rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-900 outline-none transition hover:border-neutral-300 focus:border-neutral-900"
              >
                {regions.map((region) => (
                  <option key={region.id} value={region.id}>
                    {region.name} ({region.currencyCode.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
    </footer>
  );
}
