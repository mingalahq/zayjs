import { describe, expect, it } from "vitest";
import { isAllowedStoreProxyPath, rewriteUpstreamSetCookie } from "@/shared/api/proxy";

describe("Storefront /api/zay proxy security guards", () => {
  it("allows storefront and customer auth paths only", () => {
    expect(isAllowedStoreProxyPath(["store", "carts"])).toBe(true);
    expect(isAllowedStoreProxyPath(["store", "orders", "ord_123"])).toBe(true);
    expect(isAllowedStoreProxyPath(["auth", "store", "get-session"])).toBe(true);
    expect(isAllowedStoreProxyPath(["auth", "store", "sign-in", "email"])).toBe(true);
  });

  it("blocks admin, internal, empty, and traversal paths", () => {
    expect(isAllowedStoreProxyPath([])).toBe(false);
    expect(isAllowedStoreProxyPath(["admin", "orders"])).toBe(false);
    expect(isAllowedStoreProxyPath(["auth", "admin", "me"])).toBe(false);
    expect(isAllowedStoreProxyPath(["health", "ready"])).toBe(false);
    expect(isAllowedStoreProxyPath(["store", "health"])).toBe(false);
    expect(isAllowedStoreProxyPath(["store", "health", "ready"])).toBe(false);
    expect(isAllowedStoreProxyPath(["store", "..", "admin", "orders"])).toBe(false);
    expect(isAllowedStoreProxyPath(["store", "%2e%2e", "admin"])).toBe(false);
  });

  it("rewrites upstream Set-Cookie headers for first-party HTTPS and HTTP dev", () => {
    const raw =
      "zay_store.session_token=abc123; Path=/; Domain=zay-server.onrender.com; HttpOnly; Secure; SameSite=None";

    expect(rewriteUpstreamSetCookie(raw, true)).toBe(
      "zay_store.session_token=abc123; Path=/; HttpOnly; Secure; SameSite=None",
    );

    expect(rewriteUpstreamSetCookie(raw, false)).toBe(
      "zay_store.session_token=abc123; Path=/; HttpOnly; SameSite=Lax",
    );
  });
});
