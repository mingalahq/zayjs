"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCustomerSession } from "@/features/account/hooks/useAccount";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { wishlistApi } from "../api/wishlist-api";

export function useWishlist() {
  const sessionQuery = useCustomerSession();
  const userId = sessionQuery.data?.id;

  const query = useQuery({
    queryKey: storeQueryKeys.wishlist.items(userId),
    queryFn: () => wishlistApi.listItems(100, 0),
    enabled: Boolean(userId),
    retry: false,
  });

  const items = query.data?.items ?? [];
  const count = query.data?.count ?? 0;

  return {
    ...query,
    userId,
    isAuthenticated: Boolean(userId),
    isAvailable: query.data !== null,
    items,
    count,
  };
}

export function useToggleWishlist() {
  const queryClient = useQueryClient();

  return useAppMutation({
    mutationFn: async (params: {
      productId: string;
      variantId?: string | null;
      existingItemId?: string | null;
    }) => {
      if (params.existingItemId) {
        await wishlistApi.removeItem(params.existingItemId);
        return { saved: false };
      }

      await wishlistApi.addItem({
        productId: params.productId,
        variantId: params.variantId ?? null,
      });
      return { saved: true };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: storeQueryKeys.wishlist.all() });
    },
  });
}

export function useRemoveWishlistItem() {
  const queryClient = useQueryClient();

  return useAppMutation({
    mutationFn: (itemId: string) => wishlistApi.removeItem(itemId),
    successMessage: "Removed from wishlist",
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: storeQueryKeys.wishlist.all() });
    },
  });
}

export function useClearWishlist() {
  const queryClient = useQueryClient();

  return useAppMutation({
    mutationFn: () => wishlistApi.clearItems(),
    successMessage: "Wishlist cleared",
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: storeQueryKeys.wishlist.all() });
    },
  });
}
