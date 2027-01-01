export const ROUTES = {
  home: "/",
  catalog: "/#catalog",
  checkout: "/checkout",
  account: "/account",
  accountResetPassword: "/account/reset-password",
  products: "/products",
  productDetail: (id: string) => `/products/${id}`,
  orders: "/orders",
  trackOrder: "/track-order",
  orderDetail: (id: string, guestToken?: string) => {
    const query = guestToken ? `?token=${encodeURIComponent(guestToken)}` : "";
    return `/orders/${id}${query}`;
  },
} as const;
