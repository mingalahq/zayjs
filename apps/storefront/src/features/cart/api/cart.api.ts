import { STOREFRONT_DEFAULTS } from "@zay/config/client";
import { getStoreSdk } from "@/shared/api/client";

export const CART_STORAGE_KEY = STOREFRONT_DEFAULTS.cartStorageKey;
export const REGION_STORAGE_KEY = STOREFRONT_DEFAULTS.regionStorageKey;

export const cartApi = {
  retrieve(cartId: string) {
    return getStoreSdk().store.carts.retrieve(cartId, { cache: "no-store" });
  },

  create(regionId: string) {
    return getStoreSdk().store.carts.create({ regionId }, { cache: "no-store" });
  },

  addLineItem(cartId: string, variantId: string, quantity = 1) {
    return getStoreSdk().store.carts.addLineItem(
      cartId,
      { variantId, quantity },
      { cache: "no-store" },
    );
  },

  updateLineItem(cartId: string, lineId: string, quantity: number) {
    return getStoreSdk().store.carts.updateLineItem(
      cartId,
      lineId,
      { quantity },
      { cache: "no-store" },
    );
  },

  removeLineItem(cartId: string, lineId: string) {
    return getStoreSdk().store.carts.removeLineItem(cartId, lineId, {
      cache: "no-store",
    });
  },

  applyPromo(cartId: string, code: string) {
    return getStoreSdk().store.carts.applyPromotion(cartId, { code }, { cache: "no-store" });
  },

  removePromo(cartId: string, code: string) {
    return getStoreSdk().store.carts.removePromotion(cartId, code, { cache: "no-store" });
  },
};
