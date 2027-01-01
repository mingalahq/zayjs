"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CartDTO } from "@zay/types";
import { useToast } from "@zay/ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ZayApiError } from "@/shared/api/client";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { CART_STORAGE_KEY, cartApi, REGION_STORAGE_KEY } from "../api/cart-api";

interface CartContextValue {
  cart: CartDTO | null;
  cartId: string | null;
  isLoading: boolean;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  itemCount: number;
  addToCart: (vars: { variantId: string; regionId: string; quantity?: number }) => Promise<void>;
  isAdding: boolean;
  updateQuantity: (lineId: string, quantity: number) => Promise<void>;
  isUpdatingQuantity: boolean;
  applyPromo: (code: string) => Promise<void>;
  removePromo: (code: string) => Promise<void>;
  isApplyingPromo: boolean;
  syncCart: (nextCart: CartDTO) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [cartId, setCartId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setCartId(window.localStorage.getItem(CART_STORAGE_KEY));
    setHydrated(true);
  }, []);

  const cartQuery = useQuery({
    queryKey: storeQueryKeys.cart.active(cartId),
    queryFn: async () => {
      if (!cartId) {
        return null;
      }

      try {
        const result = await cartApi.retrieve(cartId);

        if (result.cart.completedAt) {
          return null;
        }

        return result.cart;
      } catch (err) {
        if (err instanceof ZayApiError && (err.status === 404 || err.status === 410)) {
          return null;
        }

        throw err;
      }
    },
    enabled: Boolean(cartId),
  });

  useEffect(() => {
    if (cartId && cartQuery.isSuccess && cartQuery.data === null) {
      window.localStorage.removeItem(CART_STORAGE_KEY);
      setCartId(null);
    }
  }, [cartId, cartQuery.data, cartQuery.isSuccess]);

  const setCartCache = useCallback(
    (nextCart: CartDTO) => {
      queryClient.setQueryData(storeQueryKeys.cart.active(nextCart.id), nextCart);
    },
    [queryClient],
  );

  const addMutation = useAppMutation({
    mutationFn: async (vars: { variantId: string; regionId: string; quantity?: number }) => {
      let activeCartId = window.localStorage.getItem(CART_STORAGE_KEY);
      const savedRegion = window.localStorage.getItem(REGION_STORAGE_KEY);

      if (!activeCartId || savedRegion !== vars.regionId) {
        const created = await cartApi.create(vars.regionId);
        activeCartId = created.cart.id;
      }

      const result = await cartApi.addLineItem(activeCartId, vars.variantId, vars.quantity ?? 1);
      window.localStorage.setItem(CART_STORAGE_KEY, result.cart.id);
      window.localStorage.setItem(REGION_STORAGE_KEY, vars.regionId);

      return result.cart;
    },
    successMessage: "Item added to cart successfully.",
    errorMessage: "Unable to add item to cart.",
    onSuccess: (nextCart) => {
      setCartId(nextCart.id);
      setCartCache(nextCart);
      setDrawerOpen(true);
    },
  });

  const qtyMutation = useAppMutation({
    mutationFn: async (vars: { lineId: string; quantity: number }) => {
      if (!cartId) {
        throw new Error("No active cart");
      }

      const result =
        vars.quantity <= 0
          ? await cartApi.removeLineItem(cartId, vars.lineId)
          : await cartApi.updateLineItem(cartId, vars.lineId, vars.quantity);

      return result.cart;
    },
    errorMessage: "Unable to update cart quantity.",
    onSuccess: (nextCart) => setCartCache(nextCart),
  });

  const promoMutation = useAppMutation({
    mutationFn: async (code: string) => {
      if (!cartId) {
        throw new Error("No active cart");
      }

      const result = await cartApi.applyPromo(cartId, code.trim());

      return result.cart;
    },
    successMessage: "Promo code applied successfully.",
    errorMessage: "Unable to apply promo code.",
    onSuccess: (nextCart) => {
      setCartCache(nextCart);
    },
  });

  const removePromoMutation = useAppMutation({
    mutationFn: async (code: string) => {
      if (!cartId) {
        throw new Error("No active cart");
      }

      const result = await cartApi.removePromo(cartId, code);

      return result.cart;
    },
    errorMessage: "Unable to remove promo code.",
    onSuccess: (nextCart) => {
      setCartCache(nextCart);
      toast.info("Promo code removed.");
    },
  });

  const clearCart = useCallback(() => {
    window.localStorage.removeItem(CART_STORAGE_KEY);
    setCartId(null);
    queryClient.removeQueries({ queryKey: storeQueryKeys.cart.all() });
  }, [queryClient]);

  const { mutateAsync: addItemAsync, isPending: isAdding } = addMutation;
  const { mutateAsync: updateQtyAsync, isPending: isUpdatingQuantity } = qtyMutation;
  const { mutateAsync: applyPromoAsync, isPending: isApplyingPromoAdd } = promoMutation;
  const { mutateAsync: removePromoAsync, isPending: isRemovingPromo } = removePromoMutation;
  const isApplyingPromo = isApplyingPromoAdd || isRemovingPromo;
  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const cart = cartQuery.data ?? null;
  const itemCount = useMemo(
    () => (cart?.items ?? []).reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      cart,
      cartId,
      isLoading: !hydrated || (Boolean(cartId) && cartQuery.isLoading),
      drawerOpen,
      openDrawer,
      closeDrawer,
      itemCount,
      addToCart: async (vars) => {
        await addItemAsync(vars);
      },
      isAdding,
      updateQuantity: async (lineId, quantity) => {
        await updateQtyAsync({ lineId, quantity });
      },
      isUpdatingQuantity,
      applyPromo: async (code) => {
        await applyPromoAsync(code);
      },
      removePromo: async (code) => {
        await removePromoAsync(code);
      },
      isApplyingPromo,
      syncCart: setCartCache,
      clearCart,
    }),
    [
      addItemAsync,
      applyPromoAsync,
      cart,
      cartId,
      cartQuery.isLoading,
      clearCart,
      closeDrawer,
      drawerOpen,
      hydrated,
      isAdding,
      isApplyingPromo,
      isUpdatingQuantity,
      itemCount,
      openDrawer,
      removePromoAsync,
      setCartCache,
      updateQtyAsync,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);

  if (!ctx) {
    throw new Error("useCart must be used inside CartProvider");
  }

  return ctx;
}
