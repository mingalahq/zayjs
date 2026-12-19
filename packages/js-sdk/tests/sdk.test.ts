import { describe, expect, it, vi } from "vitest";
import {
  createIdempotencyKey,
  createMemoryTokenStorage,
  createZaySDK,
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_REPLAYED_HEADER,
  PUBLISHABLE_KEY_HEADER,
  SET_AUTH_TOKEN_HEADER,
  type TokenStorage,
  withIdempotency,
  ZayApiError,
} from "../src/index.js";

function jsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  const status = init.status ?? 200;
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

describe("@zay/js-sdk", () => {
  describe("idempotency helpers", () => {
    it("generates unique RFC-4122 keys with optional prefix within 255 chars", () => {
      const a = createIdempotencyKey();
      const b = createIdempotencyKey();
      expect(a).not.toBe(b);
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

      const prefixed = createIdempotencyKey("checkout_");
      expect(prefixed.startsWith("checkout_")).toBe(true);
      expect(prefixed.length).toBeLessThanOrEqual(255);

      const longPrefixA = createIdempotencyKey("x".repeat(300));
      const longPrefixB = createIdempotencyKey("x".repeat(300));
      expect(longPrefixA.length).toBe(255);
      expect(longPrefixB.length).toBe(255);
      expect(longPrefixA).not.toBe(longPrefixB);
    });

    it("supports explicit and auto-generated Idempotency-Key headers on mutating calls only", async () => {
      const seenHeaders: Array<{ method: string; key: string | null }> = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        seenHeaders.push({
          method: init?.method ?? "GET",
          key: headers.get(IDEMPOTENCY_HEADER),
        });

        return jsonResponse(
          { order: { id: "ord_1" } },
          { headers: { [IDEMPOTENCY_REPLAYED_HEADER]: "true", "X-Request-Id": "req_1" } },
        );
      }) as unknown as typeof fetch;

      const sdk = createZaySDK({
        baseUrl: "https://api.example.com/",
        fetch: mockFetch,
        idempotency: { autoGenerate: true, keyPrefix: "zay_" },
      });

      await sdk.store.regions.list();
      expect(seenHeaders[0]).toEqual({ method: "GET", key: null });

      await sdk.store.carts.complete("cart_1", withIdempotency("fixed-key-123"));
      expect(seenHeaders[1]).toEqual({ method: "POST", key: "fixed-key-123" });

      await sdk.store.carts.create({ regionId: "reg_1" });
      expect(seenHeaders[2]?.method).toBe("POST");
      expect(seenHeaders[2]?.key?.startsWith("zay_")).toBe(true);

      const { meta } = await sdk.client.requestWithMeta("POST", "/store/carts/cart_1/complete");
      expect(meta.replayed).toBe(true);
      expect(meta.requestId).toBe("req_1");
    });

    it("flags 409 idempotency conflicts cleanly on ZayApiError", async () => {
      const mockFetch = vi.fn(async () =>
        jsonResponse(
          {
            error: "IDEMPOTENCY_KEY_MISMATCH",
            message: "Payload mismatch",
            requestId: "req_409",
          },
          { status: 409 },
        ),
      ) as unknown as typeof fetch;

      const sdk = createZaySDK({ baseUrl: "http://localhost:9000", fetch: mockFetch });

      await expect(
        sdk.store.carts.complete("cart_1", withIdempotency("dup-key")),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(ZayApiError);
        const apiErr = err as ZayApiError;
        expect(apiErr.status).toBe(409);
        expect(apiErr.code).toBe("IDEMPOTENCY_KEY_MISMATCH");
        expect(apiErr.requestId).toBe("req_409");
        expect(apiErr.isIdempotencyConflict).toBe(true);

        return true;
      });
    });
  });

  describe("auth strategies", () => {
    it("supports React Native bearer mode with async TokenStorage & set-auth-token capture", async () => {
      let persisted: string | null = null;
      const asyncStorage: TokenStorage = {
        async getToken() {
          return persisted;
        },
        async setToken(next) {
          persisted = next;
        },
      };

      const capturedAuthHeaders: Array<string | null> = [];
      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        capturedAuthHeaders.push(headers.get("Authorization"));

        if (String(url).endsWith("/auth/store/sign-in/email")) {
          return jsonResponse(
            { user: { id: "u_1", email: "buyer@example.com" } },
            { headers: { [SET_AUTH_TOKEN_HEADER]: "rn_session_tok_123" } },
          );
        }

        if (String(url).endsWith("/auth/store/sign-out")) {
          return jsonResponse({}, { status: 204 });
        }

        return jsonResponse({ customer: { id: "cust_1", email: "buyer@example.com" } });
      }) as unknown as typeof fetch;

      const sdk = createZaySDK({
        baseUrl: "http://192.168.1.50:9000",
        auth: { mode: "bearer", tokenStorage: asyncStorage },
        publishableKey: "pk_zay_mobile_1",
        fetch: mockFetch,
      });

      await sdk.auth.store.signIn({ email: "buyer@example.com", password: "secret" });
      expect(persisted).toBe("rn_session_tok_123");

      const me = await sdk.store.customers.retrieveMe();
      expect(me.customer.email).toBe("buyer@example.com");
      expect(capturedAuthHeaders[1]).toBe("Bearer rn_session_tok_123");

      await sdk.auth.store.signOut();
      expect(persisted).toBeNull();
    });

    it("supports server-to-server api-key mode and scopes publishableKey to /store/*", async () => {
      const calls: Array<{
        url: string;
        auth: string | null;
        pubKey: string | null;
      }> = [];

      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        calls.push({
          url: String(url),
          auth: headers.get("Authorization"),
          pubKey: headers.get(PUBLISHABLE_KEY_HEADER),
        });

        return jsonResponse({ products: [], count: 0 });
      }) as unknown as typeof fetch;

      const sdk = createZaySDK({
        baseUrl: "https://api.zay.dev",
        auth: { mode: "api-key", secretKey: "sk_zay_live_secret" },
        publishableKey: "pk_zay_store_1",
        fetch: mockFetch,
      });

      await sdk.store.products.list({ currencyCode: "mmk", q: "shirt" });
      await sdk.admin.products.list({ status: "published", limit: 10 });
      await sdk.client.get("/storefront/health");

      expect(calls[0]).toEqual({
        url: "https://api.zay.dev/store/products?currency_code=mmk&q=shirt",
        auth: "Bearer sk_zay_live_secret",
        pubKey: "pk_zay_store_1",
      });
      expect(calls[1]).toEqual({
        url: "https://api.zay.dev/admin/products?status=published&limit=10",
        auth: "Bearer sk_zay_live_secret",
        pubKey: null,
      });
      expect(calls[2]).toEqual({
        url: "https://api.zay.dev/storefront/health",
        auth: "Bearer sk_zay_live_secret",
        pubKey: null,
      });
    });

    it("appends query params with & when path already has a query string and trims baseUrl", async () => {
      const urls: string[] = [];
      const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
        urls.push(String(url));
        return jsonResponse({ ok: true });
      }) as unknown as typeof fetch;

      const sdk = createZaySDK({
        baseUrl: "  https://api.zay.dev///  ",
        fetch: mockFetch,
      });

      await sdk.client.get("/store/products?currency_code=mmk", { query: { limit: 10 } });

      expect(urls).toEqual(["https://api.zay.dev/store/products?currency_code=mmk&limit=10"]);
    });

    it("exposes in-memory token storage helper", async () => {
      const storage = createMemoryTokenStorage("init");
      expect(await storage.getToken()).toBe("init");
      await storage.setToken("next");
      expect(await storage.getToken()).toBe("next");
    });
  });

  describe("namespaces & uploads", () => {
    it("routes .auth.admin, .store.shippingOptions, and .admin.uploads cleanly", async () => {
      const requests: Array<{ url: string; method: string; isFormData: boolean }> = [];
      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        requests.push({
          url: String(url),
          method: init?.method ?? "GET",
          isFormData: typeof FormData !== "undefined" && init?.body instanceof FormData,
        });

        return jsonResponse({
          user: { id: "adm_1", email: "admin@zay.local" },
          roles: ["super_admin"],
          roleLabel: "Super Admin",
          permissions: ["*"],
          shipping_options: [],
          count: 0,
          file: { key: "k", url: "/uploads/k", size: 4, mimeType: "text/plain" },
        });
      }) as unknown as typeof fetch;

      const sdk = createZaySDK({ baseUrl: "http://localhost:9000", fetch: mockFetch });

      await sdk.auth.admin.signIn({ email: "admin@zay.local", password: "password123" });
      await sdk.store.shippingOptions.list({
        regionId: "reg_mm",
        countryCode: "MM",
        subtotal: 5000,
      });
      await sdk.admin.uploads.upload(new Blob(["test"], { type: "text/plain" }), "products");

      expect(requests[0]).toEqual({
        url: "http://localhost:9000/auth/admin/sign-in/email",
        method: "POST",
        isFormData: false,
      });
      expect(requests[1]).toEqual({
        url: "http://localhost:9000/auth/admin/me",
        method: "GET",
        isFormData: false,
      });
      expect(requests[2]).toEqual({
        url: "http://localhost:9000/store/shipping-options?region_id=reg_mm&country_code=mm&subtotal=5000",
        method: "GET",
        isFormData: false,
      });
      expect(requests[3]).toEqual({
        url: "http://localhost:9000/admin/uploads",
        method: "POST",
        isFormData: true,
      });
    });

    it("routes extended typed admin resources with encoded paths and query params", async () => {
      const calls: Array<{ url: string; method: string; body: string | null }> = [];
      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(url),
          method: init?.method ?? "GET",
          body: typeof init?.body === "string" ? init.body : null,
        });

        return jsonResponse({ data: { ok: true } });
      }) as unknown as typeof fetch;

      const sdk = createZaySDK({ baseUrl: "http://localhost:9000", fetch: mockFetch });

      await sdk.admin.products.list({ sales_channel_id: "sc_1", limit: 20 });
      await sdk.admin.orders.shipFulfillment("ord_1", "ful_1", { trackingNumber: "TRK-99" });
      await sdk.admin.inventory.adjustLevel("inv_1", "loc_1", { delta: 5 });
      await sdk.admin.salesChannels.updateProducts("sc_1", { add: ["prod_1"] });
      await sdk.admin.rbac.listRoles();
      await sdk.admin.kernel.meta();
      await sdk.admin.campaigns.list();
      await sdk.admin.campaigns.list({ q: "holiday", sort: "name", direction: "desc" });

      expect(calls).toEqual([
        {
          url: "http://localhost:9000/admin/products?sales_channel_id=sc_1&limit=20",
          method: "GET",
          body: null,
        },
        {
          url: "http://localhost:9000/admin/orders/ord_1/fulfillments/ful_1/ship",
          method: "POST",
          body: JSON.stringify({ trackingNumber: "TRK-99" }),
        },
        {
          url: "http://localhost:9000/admin/inventory-items/inv_1/location-levels/loc_1",
          method: "PATCH",
          body: JSON.stringify({ delta: 5 }),
        },
        {
          url: "http://localhost:9000/admin/sales-channels/sc_1/products",
          method: "POST",
          body: JSON.stringify({ add: ["prod_1"] }),
        },
        {
          url: "http://localhost:9000/admin/rbac/roles",
          method: "GET",
          body: null,
        },
        {
          url: "http://localhost:9000/admin/kernel/meta",
          method: "GET",
          body: null,
        },
        {
          url: "http://localhost:9000/admin/campaigns",
          method: "GET",
          body: null,
        },
        {
          url: "http://localhost:9000/admin/campaigns?q=holiday&sort=name&direction=desc",
          method: "GET",
          body: null,
        },
      ]);
    });

    it("validates response payloads at runtime via client.requestValidated()", async () => {
      const mockFetch = vi.fn(async () =>
        jsonResponse({ data: { id: "prod_1", title: "Tea" } }),
      ) as unknown as typeof fetch;

      const sdk = createZaySDK({ baseUrl: "http://localhost:9000", fetch: mockFetch });
      const validSchema = {
        parse(raw: unknown): { id: string; title: string } {
          if (
            typeof raw === "object" &&
            raw !== null &&
            typeof (raw as { id?: unknown }).id === "string" &&
            typeof (raw as { title?: unknown }).title === "string"
          ) {
            return raw as { id: string; title: string };
          }

          throw new Error("Invalid response contract");
        },
      };

      const product = await sdk.client.requestValidated(
        "GET",
        "/admin/products/prod_1",
        validSchema,
      );
      expect(product).toEqual({ id: "prod_1", title: "Tea" });

      const failingSchema = {
        parse(): never {
          throw new Error("Missing required field: price");
        },
      };

      await expect(
        sdk.client.requestValidated("GET", "/admin/products/prod_1", failingSchema),
      ).rejects.toThrow("Missing required field: price");
    });
  });
});
