import type { OrderDTO } from "@zay/types";
import { getStoreSdk, STORE_API_URL, ZayApiError } from "@/shared/api/client";

export const storeOrdersApi = {
  async fetchOrder(
    id: string,
    options: { baseUrl?: string; cookie?: string; token?: string } = {},
  ): Promise<OrderDTO | null> {
    try {
      const data = await getStoreSdk(options.baseUrl ?? STORE_API_URL).store.orders.retrieve(id, {
        cache: "no-store",
        headers: options.cookie ? { cookie: options.cookie } : undefined,
        token: options.token,
      });

      return data.order ?? null;
    } catch (err) {
      if (
        err instanceof ZayApiError &&
        (err.status === 401 || err.status === 403 || err.status === 404)
      ) {
        return null;
      }

      throw err;
    }
  },

  lookupOrder(input: { orderNumber: string; email: string }) {
    return getStoreSdk().store.orders.lookup(input);
  },
};
