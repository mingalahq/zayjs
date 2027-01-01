export const storeQueryKeys = {
  account: {
    session: () => ["store", "account", "session"] as const,
    ordersAll: () => ["store", "account", "orders"] as const,
    orders: (userId: string | undefined) => ["store", "account", "orders", userId] as const,
    customerAll: () => ["store", "account", "customer"] as const,
    customer: (userId: string | undefined) => ["store", "account", "customer", userId] as const,
  },
  cart: {
    active: (cartId: string | null) => ["store", "cart", cartId] as const,
    all: () => ["store", "cart"] as const,
  },
  wishlist: {
    all: () => ["store", "wishlist"] as const,
    items: (userId: string | undefined) => ["store", "wishlist", "items", userId] as const,
  },
  checkout: {
    customer: () => ["store", "checkout", "customer"] as const,
    shippingOptions: (params: {
      regionId?: string | null;
      countryCode?: string;
      subtotal?: number;
    }) =>
      [
        "store",
        "checkout",
        "shipping-options",
        params.regionId ?? null,
        params.countryCode ?? null,
        params.subtotal ?? null,
      ] as const,
    paymentProviders: () => ["store", "checkout", "payment-providers"] as const,
  },
} as const;
