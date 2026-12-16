"use client";

import type { ProductDTO } from "@zay/types";
import { Button } from "@zay/ui";
import { ArrowLeft, Check, Minus, Plus, RotateCcw, ShoppingBag, Truck } from "lucide-react";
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

export function ProductDetailView({
  product,
  activeCurrency,
  activeRegionId,
}: {
  product: ProductDTO;
  activeCurrency: string;
  activeRegionId?: string;
}) {
  const { addToCart } = useCart();
  const [selectedVariantId, setSelectedVariantId] = useState(product.variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const priceAmount = selectedVariant?.calculatedPrice?.calculatedAmount;

  async function handleAddToBag() {
    if (!selectedVariant || !activeRegionId || adding) {
      return;
    }

    setAdding(true);

    try {
      await addToCart({
        variantId: selectedVariant.id,
        regionId: activeRegionId,
        quantity,
      });
    } finally {
      setAdding(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <Link
        href="/#catalog"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 transition hover:text-neutral-950"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to shop
      </Link>

      <div className="mt-6 grid items-start gap-8 sm:mt-8 lg:grid-cols-12 lg:gap-12">
        <div className="overflow-hidden rounded-3xl border border-neutral-200/80 bg-stone-100 lg:col-span-7">
          <div className="flex aspect-square w-full items-center justify-center">
            {product.thumbnail ? (
              // biome-ignore lint/performance/noImgElement: merchant product URLs can be dynamic external/local-disk origins outside Next.js static remotePatterns
              <img
                src={product.thumbnail}
                alt={product.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-stone-100 via-neutral-100 to-stone-200/70 p-10 text-center">
                <span className="flex h-24 w-24 items-center justify-center rounded-3xl bg-white/85 text-2xl font-semibold tracking-wider text-neutral-700 shadow-xs">
                  {getInitials(product.title)}
                </span>
                <span className="mt-5 text-xs font-medium uppercase tracking-[0.2em] text-neutral-400">
                  {product.handle}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-8 lg:sticky lg:top-24 lg:col-span-5">
          <div className="space-y-2">
            {product.subtitle && (
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-neutral-500">
                {product.subtitle}
              </p>
            )}
            <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl">
              {product.title}
            </h1>
            <p className="pt-1 text-lg font-semibold tabular-nums text-neutral-950 sm:text-xl">
              {formatStorePrice(priceAmount, activeCurrency)}
            </p>
          </div>

          {product.description && (
            <p className="text-sm leading-relaxed text-neutral-600">{product.description}</p>
          )}

          {product.variants.length > 0 && (
            <div className="space-y-3 border-t border-neutral-200/70 pt-6">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Select option
                </span>
                {selectedVariant?.sku && (
                  <span className="font-mono text-[11px] text-neutral-400">
                    SKU: {selectedVariant.sku}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {product.variants.map((variant) => {
                  const isSelected = variant.id === selectedVariant?.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-medium transition ${
                        isSelected
                          ? "bg-neutral-950 text-white shadow-xs"
                          : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200/80"
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" />}
                      {variant.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {selectedVariant && activeRegionId && (
            <div className="flex items-center gap-3 pt-1">
              <div className="inline-flex items-center rounded-xl bg-neutral-100 p-1">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-neutral-700 transition hover:bg-white"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-9 text-center text-sm font-semibold tabular-nums text-neutral-950">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-neutral-700 transition hover:bg-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              <Button
                size="lg"
                disabled={adding}
                onClick={() => void handleAddToBag()}
                className="flex-1 py-3"
              >
                <ShoppingBag className="h-4 w-4" />
                {adding ? "Adding..." : "Add to bag"}
              </Button>
            </div>
          )}

          <div className="space-y-3 border-t border-neutral-200/70 pt-6 text-xs text-neutral-600">
            <div className="flex items-start gap-3">
              <Truck className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
              <div>
                <p className="font-medium text-neutral-900">Fast flat-rate shipping</p>
                <p className="mt-0.5 text-neutral-500">
                  Dispatched within 1–2 business days with tracking updates.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
              <div>
                <p className="font-medium text-neutral-900">Easy 30-day returns</p>
                <p className="mt-0.5 text-neutral-500">
                  Return unused items within 30 days for a full refund.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
