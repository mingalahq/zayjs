import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { handleKernelError } from "#http/utils";
import { createGuestOrderToken, verifyGuestOrderToken } from "#modules/order/order-token";
import { createOrderStoreRouter } from "#modules/order/store-routes";
import type { ZayHonoEnv } from "#rbac/middleware";

const TEST_SECRET = "test-order-token-secret-at-least-32-chars";

describe("guest order token helpers", () => {
  it("creates and verifies a valid token for the matching order ID", () => {
    const token = createGuestOrderToken("ord_123", TEST_SECRET, 60_000, 1_000_000);
    expect(verifyGuestOrderToken("ord_123", token, TEST_SECRET, 1_030_000)).toBe(true);
    expect(verifyGuestOrderToken("ord_other", token, TEST_SECRET, 1_030_000)).toBe(false);
    expect(verifyGuestOrderToken("ord_123", token, "wrong-secret", 1_030_000)).toBe(false);
  });

  it("rejects expired or malformed tokens", () => {
    const token = createGuestOrderToken("ord_123", TEST_SECRET, 1_000, 1_000_000);
    expect(verifyGuestOrderToken("ord_123", token, TEST_SECRET, 1_005_000)).toBe(false);
    expect(verifyGuestOrderToken("ord_123", "not-a-token", TEST_SECRET)).toBe(false);
    expect(verifyGuestOrderToken("ord_123", "", TEST_SECRET)).toBe(false);
  });
});

describe("GET /store/orders/:id access control", () => {
  const sampleOrder = {
    id: "ord_123",
    displayId: 1001,
    email: "su.su@example.com",
    currencyCode: "mmk",
    status: "pending",
    items: [],
    subtotal: 10000,
    taxTotal: 0,
    shippingTotal: 0,
    discountTotal: 0,
    total: 10000,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  function buildApp(
    authUser: { id: string; email: string; emailVerified?: boolean } | null = null,
  ) {
    const app = new Hono<ZayHonoEnv>();
    app.onError(handleKernelError);
    app.use("*", async (c, next) => {
      c.set("authUser", authUser);
      c.set("principal", null);
      await next();
    });
    const orderRouter = createOrderStoreRouter({
      orderService: {
        retrieve: vi.fn().mockResolvedValue(sampleOrder),
      } as never,
      paymentService: {
        findCollectionsByIds: vi.fn().mockResolvedValue([]),
      } as never,
      fulfillmentService: {
        findByIds: vi.fn().mockResolvedValue([]),
      } as never,
      linkRegistry: {
        findLinkedIds: vi.fn().mockResolvedValue({ map: new Map() }),
      } as never,
      orderTokenSecret: TEST_SECRET,
    });
    app.route("/store/orders", orderRouter);

    return app;
  }

  it("denies unauthenticated callers without a guest token (404)", async () => {
    const res = await buildApp(null).request("/store/orders/ord_123");
    expect(res.status).toBe(404);
  });

  it("denies a different authenticated customer (404)", async () => {
    const res = await buildApp({ id: "u_other", email: "kyaw.kyaw@example.com" }).request(
      "/store/orders/ord_123",
    );
    expect(res.status).toBe(404);
  });

  it("allows the authenticated order owner (case-insensitive email match)", async () => {
    const res = await buildApp({ id: "u_owner", email: "SU.SU@example.com" }).request(
      "/store/orders/ord_123",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { order: { id: string } } };
    expect(body.data.order.id).toBe("ord_123");
  });

  it("allows a guest caller with a valid x-order-token header and rejects the query parameter", async () => {
    const token = createGuestOrderToken("ord_123", TEST_SECRET);
    const headerRes = await buildApp(null).request("/store/orders/ord_123", {
      headers: { "x-order-token": token },
    });
    expect(headerRes.status).toBe(200);

    const queryRes = await buildApp(null).request(
      `/store/orders/ord_123?token=${encodeURIComponent(token)}`,
    );
    expect(queryRes.status).toBe(404);
  });

  it("denies an authenticated but unverified customer matching by email (404)", async () => {
    const res = await buildApp({
      id: "u_owner",
      email: "su.su@example.com",
      emailVerified: false,
    }).request("/store/orders/ord_123");
    expect(res.status).toBe(404);
  });
});
