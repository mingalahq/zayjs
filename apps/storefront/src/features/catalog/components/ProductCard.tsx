"use client";

import type { ProductDTO } from "@zay/types";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useCart } from "@/features/cart/hooks/useCart";
import { formatStorePrice } from "@/shared/lib/format";

function getInitials(title: string): string {
  const words = title.trim().split(/\s+/);

  if (words.length >= 2) {
    return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase();
  }

  return title.slice(0, 2).toUpperCase();
}

export function ProductCard({
  product,
  activeCurrency,
  activeRegionId,
}: {
  product: ProductDTO;
  activeCurrency: string;
  activeRegionId?: string;
}) {
  const { addToCart } = useCart();
  const [adding, setAdding] = useState(false);

  const firstVariant = product.variants[0];
  const price = firstVariant?.calculatedPrice;
  const variantCount = product.variants.length;

  async function handleQuickAdd() {
    if (!firstVariant || !activeRegionId || adding) {
      return;
    }

    setAdding(true);

    try {
      await addToCart({
        variantId: firstVariant.id,
        regionId: activeRegionId,
        quantity: 1,
      });
    } finally {
      setAdding(false);
    }
  }

  return (
    <article className="group flex flex-col">
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-neutral-200/80 bg-stone-100 transition-colors group-hover:border-neutral-300">
        <Link
          href={`/products/${product.id}`}
          className="flex h-full w-full items-center justify-center"
        >
          {product.thumbnail ? (
            // biome-ignore lint/performance/noImgElement: merchant product URLs can be dynamic external/local-disk origins outside Next.js static remotePatterns
            <img
              src={product.thumbnail}
              alt={product.title}
              className="h-full w-full object-cover transition duration-500 ease-out group-hover:scale-[1.04]"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-stone-100 via-neutral-100 to-stone-200/70 p-6 text-center transition duration-500 group-hover:scale-[1.02]">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/80 text-lg font-semibold tracking-wider text-neutral-700 shadow-xs">
                {getInitials(product.title)}
              </span>
            </div>
          )}
        </Link>

        {firstVariant && activeRegionId && (
          <div
            className={`absolute right-2.5 bottom-2.5 transition-opacity duration-200 sm:right-3 sm:bottom-3 ${
              adding
                ? "opacity-100"
                : "sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover:opacity-100"
            }`}
          >
            <button
              type="button"
              disabled={adding}
              onClick={() => void handleQuickAdd()}
              className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full bg-neutral-950/92 px-3 py-1.5 text-[11px] font-medium text-white shadow-sm backdrop-blur-sm transition hover:bg-neutral-900 disabled:cursor-not-allowed disabled:opacity-60 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              {adding ? "Adding..." : "Add"}
            </button>
          </div>
        )}
      </div>

      <div className="mt-2.5 flex flex-col gap-1 sm:mt-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <Link
            href={`/products/${product.id}`}
            className="block truncate text-xs font-medium text-neutral-950 transition hover:text-neutral-600 sm:text-sm"
          >
            {product.title}
          </Link>
          <p className="mt-0.5 truncate text-[11px] text-neutral-500 sm:text-xs">
            {product.subtitle || firstVariant?.title || "Standard"}
          </p>
        </div>

        <div className="shrink-0 sm:text-right">
          <p className="text-xs font-medium tabular-nums text-neutral-950 sm:text-sm">
            {formatStorePrice(price?.calculatedAmount, activeCurrency)}
          </p>
          {variantCount > 1 && (
            <p className="mt-0.5 text-[11px] text-neutral-400">{variantCount} options</p>
          )}
        </div>
      </div>
    </article>
  );
}
