"use client";

import { IconHeart as Heart, IconHeartFilled as HeartFilled } from "@tabler/icons-react";
import { useToast } from "@zay/ui";
import { useToggleWishlist, useWishlist } from "../hooks/useWishlist";

interface WishlistButtonProps {
  productId: string;
  productTitle: string;
  variantId?: string | null;
  variant?: "overlay" | "outline";
}

export function WishlistButton({
  productId,
  productTitle,
  variantId = null,
  variant = "overlay",
}: WishlistButtonProps) {
  const { toast } = useToast();
  const { isAuthenticated, isAvailable, items } = useWishlist();
  const toggleMutation = useToggleWishlist();

  if (isAuthenticated && !isAvailable) {
    return null;
  }

  const existing = items.find(
    (item) =>
      item.productId === productId &&
      (variantId ? item.variantId === variantId || item.variantId === null : true),
  );
  const isSaved = Boolean(existing);

  const handleClick = () => {
    if (!isAuthenticated) {
      toast.info("Sign in to save items to your wishlist.");
      return;
    }

    toggleMutation.mutate(
      {
        productId,
        variantId,
        existingItemId: existing?.id ?? null,
      },
      {
        onSuccess: (res) => {
          toast.success(
            res.saved
              ? `Saved "${productTitle}" to wishlist`
              : `Removed "${productTitle}" from wishlist`,
          );
        },
      },
    );
  };

  const baseClass =
    variant === "overlay"
      ? "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/85 text-neutral-700 shadow-xs backdrop-blur-sm transition hover:bg-white hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
      : "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-700 transition hover:border-neutral-300 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <button
      type="button"
      disabled={toggleMutation.isPending}
      aria-label={
        isSaved ? `Remove ${productTitle} from wishlist` : `Save ${productTitle} to wishlist`
      }
      aria-pressed={isSaved}
      onClick={handleClick}
      className={baseClass}
    >
      {isSaved ? (
        <HeartFilled className="h-4 w-4 text-rose-500" aria-hidden="true" />
      ) : (
        <Heart className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
