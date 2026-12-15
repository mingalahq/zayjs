import { describe, expect, it } from "vitest";
import {
  extractAdminProxyTarget,
  isAllowedAdminProxyPath,
  rewriteAdminSetCookie,
} from "../api/zay.js";

describe("@zay/admin same-origin proxy", () => {
  it("extracts segments and preserves user query params from Vercel rewrites and direct paths", () => {
    expect(
      extractAdminProxyTarget("/api/zay?__zayPath=auth/admin/sign-in/email"),
    ).toEqual({
      segments: ["auth", "admin", "sign-in", "email"],
      search: "",
    });

    expect(
      extractAdminProxyTarget("/api/zay?__zayPath=admin/products&limit=20&q=tee"),
    ).toEqual({
      segments: ["admin", "products"],
      search: "?limit=20&q=tee",
    });

    expect(extractAdminProxyTarget("/api/zay/admin/orders/ord_1?expand=items")).toEqual({
      segments: ["admin", "orders", "ord_1"],
      search: "?expand=items",
    });
  });

  it("allows only admin, auth/admin, auth/accept-invite, and uploads paths", () => {
    expect(isAllowedAdminProxyPath(["admin", "products"])).toBe(true);
    expect(isAllowedAdminProxyPath(["auth", "admin", "sign-in", "email"])).toBe(true);
    expect(isAllowedAdminProxyPath(["auth", "accept-invite"])).toBe(true);
    expect(isAllowedAdminProxyPath(["uploads", "products", "tee.png"])).toBe(true);

    expect(isAllowedAdminProxyPath([])).toBe(false);
    expect(isAllowedAdminProxyPath(["store", "products"])).toBe(false);
    expect(isAllowedAdminProxyPath(["health"])).toBe(false);
    expect(isAllowedAdminProxyPath(["admin", "..", "health"])).toBe(false);
    expect(isAllowedAdminProxyPath(["admin", "%2e%2e", "health"])).toBe(false);
  });

  it("rewrites upstream Set-Cookie headers into first-party cookies for Safari ITP compatibility", () => {
    const raw =
      "zay_admin.session_token=abc123; Domain=zay-server.onrender.com; Path=/auth; HttpOnly; SameSite=None; Secure";

    expect(rewriteAdminSetCookie(raw, true)).toBe(
      "zay_admin.session_token=abc123; Path=/; HttpOnly; SameSite=Lax; Secure",
    );
    expect(rewriteAdminSetCookie(raw, false)).toBe(
      "zay_admin.session_token=abc123; Path=/; HttpOnly; SameSite=Lax",
    );
  });
});
