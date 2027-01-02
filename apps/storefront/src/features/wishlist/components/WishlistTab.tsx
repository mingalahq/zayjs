"use client";

import { IconHeart as Heart, IconTrash as Trash2 } from "@tabler/icons-react";
import { Button, Card, EmptyState, Skeleton } from "@zay/ui";
import { formatDateTime } from "@zay/utils";
import Link from "next/link";
import { ROUTES } from "@/shared/constants/routes";
import type { StoreWishlistItem } from "../api/wishlist-api";
import { useClearWishlist, useRemoveWishlistItem } from "../hooks/useWishlist";

interface WishlistTabProps {
  isLoading: boolean;
  items: StoreWishlistItem[];
}

export function WishlistTab({ isLoading, items }: WishlistTabProps) {
  const removeMutation = useRemoveWishlistItem();
  const clearMutation = useClearWishlist();

  if (isLoading) {
    return (
      <div id="account-panel-wishlist" role="tabpanel" aria-labelledby="account-tab-wishlist">
        <Card className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Card>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div id="account-panel-wishlist" role="tabpanel" aria-labelledby="account-tab-wishlist">
        <Card>
          <EmptyState
            title="Your wishlist is empty"
            description="Tap the heart icon on any product to save it here for later."
            action={
              <Button render={<Link href={ROUTES.catalog} />} nativeButton={false}>
                Browse products
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div
      id="account-panel-wishlist"
      role="tabpanel"
      aria-labelledby="account-tab-wishlist"
      className="space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-neutral-500">
          {items.length} saved {items.length === 1 ? "item" : "items"}
        </p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={clearMutation.isPending}
          onClick={() => clearMutation.mutate()}
        >
          {clearMutation.isPending ? "Clearing..." : "Clear wishlist"}
        </Button>
      </div>

      <Card className="divide-y divide-neutral-100 p-0 sm:p-0">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-rose-500">
                <Heart className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <Link
                  href={ROUTES.productDetail(item.productId)}
                  className="block truncate text-sm font-medium text-neutral-950 transition hover:underline"
                >
                  Product {item.productId}
                </Link>
                <p className="mt-0.5 text-xs text-neutral-500">
                  Saved {formatDateTime(item.createdAt)}
                  {item.note ? ` · ${item.note}` : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:shrink-0">
              <Button
                size="sm"
                variant="secondary"
                render={<Link href={ROUTES.productDetail(item.productId)} />}
                nativeButton={false}
              >
                View product
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Remove from wishlist"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(item.id)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
