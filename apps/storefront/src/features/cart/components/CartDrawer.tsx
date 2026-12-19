"use client";

import {
  IconArrowRight as ArrowRight,
  IconMinus as Minus,
  IconPlus as Plus,
  IconShoppingBag as ShoppingBag,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import { Button, Drawer, EmptyState } from "@zay/ui";
import Link from "next/link";
import { useState } from "react";
import { TruncatedText } from "@/shared/components/TruncatedText";
import { formatStorePrice, getInitials } from "@/shared/lib/format";
import { useCart } from "../hooks/useCart";

export function CartDrawer() {
  const { cart, drawerOpen, closeDrawer, itemCount, updateQuantity } = useCart();
  const [updatingItemId, setUpdatingItemId] = useState<string | null>(null);
  const items = cart?.items ?? [];

  async function handleUpdateQuantity(itemId: string, quantity: number) {
    if (updatingItemId) {
      return;
    }

    setUpdatingItemId(itemId);
    try {
      await updateQuantity(itemId, quantity);
    } finally {
      setUpdatingItemId(null);
    }
  }

  return (
    <Drawer
      open={drawerOpen}
      onClose={closeDrawer}
      title={`Shopping Bag (${itemCount})`}
      description={
        itemCount === 0
          ? "Your bag is currently empty."
          : "Shipping and promo codes calculated at checkout."
      }
      width="max-w-md"
      footer={
        items.length > 0 && cart ? (
          <div className="w-full space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-neutral-500">Subtotal</span>
              <span className="text-base font-semibold tabular-nums text-neutral-950">
                {formatStorePrice(cart.subtotal, cart.currencyCode)}
              </span>
            </div>
            <Button
              render={<Link href="/checkout" onClick={closeDrawer} />}
              nativeButton={false}
              size="lg"
              className="w-full"
            >
              Proceed to checkout
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        ) : undefined
      }
    >
      {items.length === 0 ? (
        <EmptyState
          title="Your bag is empty"
          description="Explore the catalog to add your items."
          action={
            <Button variant="secondary" onClick={closeDrawer}>
              <ShoppingBag className="h-4 w-4" />
              Continue shopping
            </Button>
          }
        />
      ) : (
        <div className="divide-y divide-neutral-100">
          {items.map((item) => {
            const isUpdating = updatingItemId === item.id;
            return (
              <div
                key={item.id}
                className={`flex items-start gap-3.5 py-4 transition-opacity ${
                  isUpdating ? "opacity-60" : ""
                }`}
              >
                <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-xs font-semibold text-neutral-600">
                  {getInitials(item.title)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <TruncatedText className="text-sm font-medium text-neutral-950">
                        {item.title}
                      </TruncatedText>
                      <p className="mt-0.5 text-xs text-neutral-500">
                        {item.variantTitle ?? "Standard"}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-medium tabular-nums text-neutral-950">
                      {formatStorePrice(item.subtotal, cart?.currencyCode)}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <div className="inline-flex items-center gap-1 rounded-lg bg-neutral-100 p-0.5">
                      <button
                        type="button"
                        disabled={Boolean(updatingItemId)}
                        aria-label={`Decrease quantity for ${item.title}`}
                        onClick={() => void handleUpdateQuantity(item.id, item.quantity - 1)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-neutral-700 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <span className="w-6 text-center text-xs font-semibold tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(updatingItemId)}
                        aria-label={`Increase quantity for ${item.title}`}
                        onClick={() => void handleUpdateQuantity(item.id, item.quantity + 1)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-neutral-700 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(updatingItemId)}
                      aria-label={`Remove ${item.title}`}
                      onClick={() => void handleUpdateQuantity(item.id, 0)}
                      className="inline-flex cursor-pointer items-center gap-1 text-xs text-neutral-400 transition hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Drawer>
  );
}
