import { STORE_API_URL } from "@/shared/api/client";

export interface StoreWishlistItem {
  id: string;
  customerId: string;
  productId: string;
  variantId: string | null;
  note: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoreWishlistPage {
  items: StoreWishlistItem[];
  count: number;
  limit: number;
  offset: number;
}

interface Envelope<T> {
  data?: T;
  error?: { message?: string; code?: string };
}

async function wishlistRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${STORE_API_URL}/store/wishlist${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "content-type": "application/json",
      ...init.headers,
    },
  });

  const payload = (await res.json().catch(() => ({}))) as Envelope<T>;

  if (!res.ok) {
    const err = new Error(
      payload.error?.message || `Wishlist request failed (${res.status})`,
    ) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = payload.error?.code;
    throw err;
  }

  return payload.data as T;
}

export const wishlistApi = {
  async listItems(limit = 100, offset = 0): Promise<StoreWishlistPage | null> {
    try {
      return await wishlistRequest<StoreWishlistPage>(`/items?limit=${limit}&offset=${offset}`);
    } catch (err) {
      const status = (err as { status?: number }).status;

      if (status === 404 || status === 401) {
        return null;
      }

      throw err;
    }
  },

  addItem(input: { productId: string; variantId?: string | null; note?: string | null }) {
    return wishlistRequest<{ item: StoreWishlistItem }>("/items", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  removeItem(itemId: string) {
    return wishlistRequest<{ id: string; deleted: boolean }>(
      `/items/${encodeURIComponent(itemId)}`,
      { method: "DELETE" },
    );
  },

  clearItems() {
    return wishlistRequest<{ deletedCount: number }>("/items", {
      method: "DELETE",
    });
  },
};
