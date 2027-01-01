import { buildOriginUrl, PORTS } from "@zay/config";
import { productSalesChannelLink, variantPriceSetLink } from "@zay/db/internal";
import { addCartLineItemSchema, refundOrderSchema } from "@zay/types";
import { afterEach, describe, expect, it } from "vitest";
import type { ZayKernel } from "#kernel/types";
import { createTestZayKernel, type ZayKernelTestHandle } from "./helpers/test-db.js";

const ADMIN_ORIGIN = buildOriginUrl(PORTS.admin);

function extractCookieHeader(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];

  if (raw.length > 0) {
    return raw.map((c) => c.split(";")[0]).join("; ");
  }

  const single = res.headers.get("set-cookie");
  return single ? single.split(";")[0]! : "";
}

async function setupAdminCookie(kernel: ZayKernel): Promise<string> {
  const res = await kernel.app.request("/auth/admin/setup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ADMIN_ORIGIN,
    },
    body: JSON.stringify({
      name: "Commerce Sec Admin",
      email: "commerce-sec@example.com",
      password: "SuperSecurePassword123!",
    }),
  });

  expect(res.status).toBe(201);
  return extractCookieHeader(res);
}

async function createPricedProduct(
  kernel: ZayKernelTestHandle,
  opts: {
    title: string;
    handle: string;
    sku: string;
    amount: number;
    currencyCode: string;
    status?: "draft" | "published";
    salesChannelId?: string;
  },
) {
  const product = await kernel.modules.product.create({
    title: opts.title,
    handle: opts.handle,
    status: opts.status ?? "published",
    variants: [{ title: "Default", sku: opts.sku, manageInventory: false }],
  });
  const variant = product.variants[0]!;
  const priceSet = await kernel.modules.pricing.createPriceSet([
    { amount: opts.amount, currencyCode: opts.currencyCode },
  ]);
  await kernel.linkRegistry.createLink(variantPriceSetLink, variant.id, priceSet.id);

  if (opts.salesChannelId) {
    await kernel.linkRegistry.createLink(productSalesChannelLink, product.id, opts.salesChannelId);
  }

  return { product, variant, priceSet };
}

describe("Area 4: Commerce Domain Security hardening", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("CM-02, CM-03 & CM-16: rejects unpriced/wrong-currency variants, draft/cross-channel products, and completed cart mutations", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const regionUsd = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });
    const chA = await kernel.modules.salesChannel.create({ name: "Channel A" });
    const chB = await kernel.modules.salesChannel.create({ name: "Channel B" });

    // 1. Draft product rejected
    const draftProd = await createPricedProduct(kernel, {
      title: "Secret Draft",
      handle: "secret-draft",
      sku: "DRAFT-1",
      amount: 1000,
      currencyCode: "usd",
      status: "draft",
    });

    // 2. Wrong-currency product rejected (priced in EUR, added to USD cart)
    const eurProd = await createPricedProduct(kernel, {
      title: "Euro Only",
      handle: "euro-only",
      sku: "EUR-1",
      amount: 2000,
      currencyCode: "eur",
    });

    // 3. Cross-channel product rejected (linked to Channel B, cart in Channel A)
    const chBProd = await createPricedProduct(kernel, {
      title: "B2B Only",
      handle: "b2b-only",
      sku: "B2B-1",
      amount: 3000,
      currencyCode: "usd",
      salesChannelId: chB.id,
    });

    // 4. Valid published USD product in Channel A
    const validProd = await createPricedProduct(kernel, {
      title: "Valid Tee",
      handle: "valid-tee",
      sku: "VALID-1",
      amount: 2500,
      currencyCode: "usd",
      salesChannelId: chA.id,
    });

    const cart = await kernel.modules.cart.create({
      regionId: regionUsd.id,
      salesChannelId: chA.id,
      email: "buyer@example.com",
    });

    await expect(
      kernel.modules.cart.addLineItem(cart.id, { variantId: draftProd.variant.id, quantity: 1 }),
    ).rejects.toThrow(/not available for purchase/i);

    await expect(
      kernel.modules.cart.addLineItem(cart.id, { variantId: eurProd.variant.id, quantity: 1 }),
    ).rejects.toThrow(/no price configured/i);

    await expect(
      kernel.modules.cart.addLineItem(cart.id, { variantId: chBProd.variant.id, quantity: 1 }),
    ).rejects.toThrow(/not available in this sales channel/i);

    const populated = await kernel.modules.cart.addLineItem(cart.id, {
      variantId: validProd.variant.id,
      quantity: 1,
    });
    expect(populated.subtotal).toBe(2500);

    // Complete cart, then verify CM-16 immutability
    const completeRes = await kernel.app.request(`/store/carts/${cart.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(completeRes.status).toBe(201);

    await expect(
      kernel.modules.cart.update(cart.id, { email: "hacked@example.com" }),
    ).rejects.toThrow(/already completed/i);
  });

  it("CM-01 & CM-10: blocks cross-order paymentId IDOR and blocks capture/fulfill/edit on canceled orders", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);
    const cookie = await setupAdminCookie(kernel);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });
    const { variant } = await createPricedProduct(kernel, {
      title: "Hoodie",
      handle: "hoodie",
      sku: "HOOD-1",
      amount: 5000,
      currencyCode: "usd",
    });

    const createOrder = async (email: string) => {
      const cart = await kernel.modules.cart.create({ regionId: region.id, email });
      await kernel.modules.cart.addLineItem(cart.id, { variantId: variant.id, quantity: 1 });
      const res = await kernel.app.request(`/store/carts/${cart.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        data: {
          order: { id: string };
          payment_collection: { payments: Array<{ id: string }> };
        };
      };
      return {
        orderId: body.data.order.id,
        paymentId: body.data.payment_collection.payments[0]!.id,
      };
    };

    const orderA = await createOrder("a@example.com");
    const orderB = await createOrder("b@example.com");

    // CM-01: Attempting to capture Order B's payment via Order A's endpoint must fail (404)
    const crossCapture = await kernel.app.request(`/admin/orders/${orderA.orderId}/capture`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ADMIN_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({ paymentId: orderB.paymentId }),
    });
    expect(crossCapture.status).toBe(404);

    // Capture Order B legitimately, then try to refund Order B's payment via Order A
    const legitCaptureB = await kernel.app.request(`/admin/orders/${orderB.orderId}/capture`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ADMIN_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({}),
    });
    expect(legitCaptureB.status).toBe(200);

    const crossRefund = await kernel.app.request(`/admin/orders/${orderA.orderId}/refund`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ADMIN_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({ paymentId: orderB.paymentId, amount: 1000 }),
    });
    expect(crossRefund.status).toBe(400);

    // Cancel Order A, then verify CM-10: capture and edit are rejected with 409
    const cancelRes = await kernel.app.request(`/admin/orders/${orderA.orderId}/cancel`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ADMIN_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({ reason: "Customer canceled" }),
    });
    expect(cancelRes.status).toBe(200);

    const captureCanceled = await kernel.app.request(`/admin/orders/${orderA.orderId}/capture`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ADMIN_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({}),
    });
    expect(captureCanceled.status).toBe(409);

    const editCanceled = await kernel.app.request(`/admin/orders/${orderA.orderId}/edits`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ADMIN_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({
        actions: [{ type: "add_item", title: "Sneaky Item", unitPrice: 100, quantity: 1 }],
      }),
    });
    expect(editCanceled.status).toBe(409);
  });

  it("CM-05, CM-14 & CM-18: re-prices stale carts at checkout, enforces INT4 bounds, and completes $0 orders as captured", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    // CM-14: INT4 overflow bounds rejected by Zod
    expect(addCartLineItemSchema.safeParse({ variantId: "var_1", quantity: 100_000 }).success).toBe(
      false,
    );
    expect(refundOrderSchema.safeParse({ amount: 3_000_000_000 }).success).toBe(false);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });
    const { variant, priceSet } = await createPricedProduct(kernel, {
      title: "Flash Item",
      handle: "flash-item",
      sku: "FLASH-1",
      amount: 1000,
      currencyCode: "usd",
    });

    const cart = await kernel.modules.cart.create({
      regionId: region.id,
      email: "shopper@example.com",
    });
    await kernel.modules.cart.addLineItem(cart.id, { variantId: variant.id, quantity: 1 });

    // Merchant raises price from 1000 -> 4500 before shopper checks out
    await kernel.modules.pricing.replacePriceSetPrices(priceSet.id, [
      { amount: 4500, currencyCode: "usd" },
    ]);

    const completeRes = await kernel.app.request(`/store/carts/${cart.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(completeRes.status).toBe(201);
    const body = (await completeRes.json()) as { data: { order: { subtotal: number } } };
    expect(body.data.order.subtotal).toBe(4500);

    // CM-18: 100%-discounted $0 cart completes with paymentStatus = "captured"
    await kernel.modules.promotion.create({
      code: "FREE100",
      type: "standard",
      valueType: "percentage",
      value: 100,
      status: "active",
    });
    const freeCart = await kernel.modules.cart.create({
      regionId: region.id,
      email: "vip@example.com",
    });
    await kernel.modules.cart.addLineItem(freeCart.id, { variantId: variant.id, quantity: 1 });
    await kernel.modules.cart.applyPromoCode(freeCart.id, { code: "FREE100" });

    const freeRes = await kernel.app.request(`/store/carts/${freeCart.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(freeRes.status).toBe(201);
    const freeBody = (await freeRes.json()) as {
      data: { order: { total: number; paymentStatus: string } };
    };
    expect(freeBody.data.order.total).toBe(0);
    expect(freeBody.data.order.paymentStatus).toBe("captured");
  });
});
