import { buildOriginUrl, PORTS } from "@zay/config";
import { productSalesChannelLink } from "@zay/db/internal";
import { afterEach, describe, expect, it } from "vitest";
import type { ZayKernel } from "#kernel/types";
import { createTestZayKernel } from "./helpers/test-db.js";

const TEST_ORIGIN = buildOriginUrl(PORTS.storefront);

function extractCookieHeader(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];

  if (raw.length > 0) {
    return raw.map((c) => c.split(";")[0]).join("; ");
  }

  const single = res.headers.get("set-cookie");

  return single ? single.split(";")[0]! : "";
}

describe("Security & routing hardening integration", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("blocks public admin self-signup on /auth/admin/sign-up/*", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const signUpRes = await kernel.app.request("/auth/admin/sign-up/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
      },
      body: JSON.stringify({
        name: "Unauthorized Admin",
        email: "sneaky@example.com",
        password: "SuperSecurePassword123!",
      }),
    });

    expect(signUpRes.status).toBe(403);
    await expect(signUpRes.json()).resolves.toMatchObject({
      error: { code: "FORBIDDEN" },
    });
  });

  it("enforces publishable API key sales-channel scope on /store/products and /store/products/:id", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const channelA = await kernel.modules.salesChannel.create({ name: "Channel A" });
    const channelB = await kernel.modules.salesChannel.create({ name: "Channel B" });

    const prodA = await kernel.modules.product.create({
      title: "Product A",
      handle: "product-a",
      status: "published",
    });
    const prodB = await kernel.modules.product.create({
      title: "Product B",
      handle: "product-b",
      status: "published",
    });

    await kernel.linkRegistry.createLink(productSalesChannelLink, prodA.id, channelA.id);
    await kernel.linkRegistry.createLink(productSalesChannelLink, prodB.id, channelB.id);

    const setupRes = await kernel.app.request("/auth/admin/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
      },
      body: JSON.stringify({
        name: "Owner",
        email: "owner@example.com",
        password: "SuperSecurePassword123!",
      }),
    });
    expect([200, 201]).toContain(setupRes.status);
    const adminCookie = extractCookieHeader(setupRes);

    const createPkRes = await kernel.app.request("/admin/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ title: "Channel A Key", type: "publishable" }),
    });
    expect(createPkRes.status).toBe(201);
    const {
      data: { api_key: apiKey },
    } = (await createPkRes.json()) as {
      data: { api_key: { id: string; token: string } };
    };

    const linkChRes = await kernel.app.request(`/admin/api-keys/${apiKey.id}/sales-channels`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ add: [channelA.id] }),
    });
    expect(linkChRes.status).toBe(200);

    const headers = { "x-publishable-api-key": apiKey.token };

    // Default listing only returns Channel A
    const listDefault = await kernel.app.request("/store/products", { headers });
    expect(listDefault.status).toBe(200);
    const defaultBody = (await listDefault.json()) as {
      data: { products: Array<{ id: string }>; count: number };
    };
    expect(defaultBody.data.products.map((p) => p.id)).toEqual([prodA.id]);
    expect(defaultBody.data.count).toBe(1);

    // Explicit ?sales_channel_id=<channelB> must NOT bypass key scope
    const listBypass = await kernel.app.request(`/store/products?sales_channel_id=${channelB.id}`, {
      headers,
    });
    expect(listBypass.status).toBe(200);
    const bypassBody = (await listBypass.json()) as {
      data: { products: Array<{ id: string }>; count: number };
    };
    expect(bypassBody.data.products).toEqual([]);
    expect(bypassBody.data.count).toBe(0);

    // Direct retrieval of Channel A product succeeds; Channel B product returns 404
    const getAllowed = await kernel.app.request(`/store/products/${prodA.id}`, { headers });
    expect(getAllowed.status).toBe(200);

    const getForbidden = await kernel.app.request(`/store/products/${prodB.id}`, { headers });
    expect(getForbidden.status).toBe(404);
  });

  it("rejects payment session creation on completed carts and allows >2 MiB payloads on /admin/uploads", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    // Bootstrap admin for upload check
    const setupRes = await kernel.app.request("/auth/admin/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
      },
      body: JSON.stringify({
        name: "Owner",
        email: "owner@example.com",
        password: "SuperSecurePassword123!",
      }),
    });
    expect([200, 201]).toContain(setupRes.status);
    const adminCookie = extractCookieHeader(setupRes);

    // 1. Completed cart cannot initiate a new payment session
    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });
    const cart = await kernel.modules.cart.create({ regionId: region.id });
    await kernel.modules.cart.markCompleted(cart.id, new Date());

    const sessionRes = await kernel.app.request(`/store/carts/${cart.id}/payment-sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: "manual" }),
    });
    expect(sessionRes.status).toBe(400);
    await expect(sessionRes.json()).resolves.toMatchObject({
      error: { code: "CART_COMPLETED" },
    });

    // 2. Non-upload endpoint rejects >2 MiB body with 413 PAYLOAD_TOO_LARGE
    const oversizedPayload = JSON.stringify({ title: "x".repeat(2_200_000) });
    const rejectedRes = await kernel.app.request("/admin/products", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: oversizedPayload,
    });
    expect(rejectedRes.status).toBe(413);

    // 3. POST /admin/uploads accepts >2 MiB base64 JSON body (2.1 MiB raw PNG header bytes)
    const pngBytes = Buffer.alloc(2_100_000, 0);
    // Valid PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngBytes, 0);

    const uploadRes = await kernel.app.request("/admin/uploads", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        filename: "large-photo.png",
        mimeType: "image/png",
        contentBase64: pngBytes.toString("base64"),
      }),
    });
    expect(uploadRes.status).not.toBe(413);
    expect([200, 201]).toContain(uploadRes.status);
  });
});
