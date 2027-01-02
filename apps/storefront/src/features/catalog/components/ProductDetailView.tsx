"use client";

import {
  IconCheck as Check,
  IconMinus as Minus,
  IconPlus as Plus,
  IconRotate as RotateCcw,
  IconShoppingBag as ShoppingBag,
  IconTruck as Truck,
} from "@tabler/icons-react";
import type { ProductDTO } from "@zay/types";
import { Button } from "@zay/ui";
import { useState } from "react";
import { useCart } from "@/features/cart/hooks/useCart";
import { WishlistButton } from "@/features/wishlist/components/WishlistButton";
import { ZayBreadcrumbs } from "@/shared/components/ZayBreadcrumbs";
import { ROUTES } from "@/shared/constants/routes";
import { formatStorePrice } from "@/shared/lib/format";
import { ProductImage } from "./ImagePlaceholder";

export function ProductDetailView({
  activeCurrency,
  activeRegionId,
  product,
}: {
  activeCurrency: string;
  activeRegionId?: string;
  product: ProductDTO;
}) {
  const { addToCart } = useCart();

  const [selectedVariantId, setSelectedVariantId] = useState(product.variants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const priceAmount = selectedVariant?.calculatedPrice?.calculatedAmount;

  const handleAddToBag = async () => {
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
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <ZayBreadcrumbs
        className="mb-6"
        items={[{ label: "Shop", href: ROUTES.catalog }, { label: product.title }]}
      />
      <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="overflow-hidden rounded-3xl border border-neutral-200/80 bg-stone-100 lg:col-span-7">
          <div className="flex aspect-square w-full items-center justify-center">
            <ProductImage
              src={product.thumbnail}
              title={product.title}
              subtitle={product.handle}
              size="detail"
            />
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
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Select option
                </span>
                {selectedVariant?.sku && (
                  <span className="min-w-0 break-all font-mono text-[11px] text-neutral-400">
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
                      aria-pressed={isSelected}
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-medium transition ${
                        isSelected
                          ? "bg-neutral-950 text-white shadow-xs"
                          : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200/80"
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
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

              <WishlistButton
                productId={product.id}
                productTitle={product.title}
                variantId={selectedVariant.id}
                variant="outline"
              />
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
