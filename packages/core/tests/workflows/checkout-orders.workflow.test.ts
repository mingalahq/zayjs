import { salesChannelStockLocationLink, variantInventoryItemLink } from "@zay/db/internal";
import type { CartDTO, OrderDTO, PaymentProvider } from "@zay/types";
import { describe, expect, it } from "vitest";
import { createTestZayKernel } from "../helpers/test-db.js";

function createTestKernel() {
  return createTestZayKernel(
    {},
    {
      silentNotifications: true,
      authMiddleware: async (c, next) => {
        const role = c.req.header("x-zay-role");

        if (role) {
          c.set("principal", { id: "usr_admin", roles: [role] });
        }

        await next();
      },
    },
  );
}

describe("Checkout & Orders (Carts, Promotions, Fulfillment, Refunds)", () => {
  it("runs complete checkout -> capture -> split fulfillment -> partial refund -> return E2E", async () => {
    const kernel = await createTestKernel();

    // Setup Region, Sales Channel, Stock Location, Product, Inventory, Promo
    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      taxInclusive: false,
      countries: [{ iso2: "us", iso3: "usa", name: "United States" }],
    });
    const channel = await kernel.modules.salesChannel.create({
      name: "Web",
      isDefault: true,
    });
    const warehouse = await kernel.modules.stockLocation.create({
      name: "US East WH",
    });
    await kernel.linkRegistry.createLink(salesChannelStockLocationLink, channel.id, warehouse.id);

    const prodWf = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Zay Studio Hoodie",
      status: "published",
      salesChannelIds: [channel.id],
      variants: [
        {
          title: "Charcoal / L",
          sku: "HOODIE-L",
          prices: [{ currencyCode: "usd", amount: 5000 }],
        },
      ],
    });
    const variant = prodWf.output.product.variants[0]!;

    const invItem = await kernel.modules.inventory.createItem({
      sku: "HOODIE-L",
      title: "Zay Studio Hoodie",
    });
    await kernel.modules.inventory.upsertLevel(invItem.id, {
      locationId: warehouse.id,
      stockedQuantity: 20,
    });
    await kernel.linkRegistry.createLink(variantInventoryItemLink, variant.id, invItem.id);

    await kernel.modules.promotion.create({
      code: "WELCOME10",
      valueType: "percentage",
      value: 10,
    });

    // 1. Create Cart & add qty 2 (subtotal = 10000)
    const cartRes = await kernel.app.request("/store/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regionId: region.id,
        salesChannelId: channel.id,
        email: "buyer@zay.local",
      }),
    });
    expect(cartRes.status).toBe(201);
    const {
      data: { cart: createdCart },
    } = (await cartRes.json()) as { data: { cart: CartDTO } };

    await kernel.app.request(`/store/carts/${createdCart.id}/line-items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ variantId: variant.id, quantity: 2 }),
    });

    // 2. Apply WELCOME10 (-10% = -1000) & attach flat-rate shipping (+500)
    await kernel.app.request(`/store/carts/${createdCart.id}/promotions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "WELCOME10" }),
    });
    const shipRes = await kernel.app.request(`/store/carts/${createdCart.id}/shipping-methods`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: "flat-rate", name: "Standard" }),
    });
    const {
      data: { cart: pricedCart },
    } = (await shipRes.json()) as { data: { cart: CartDTO } };
    expect(pricedCart.subtotal).toBe(10000);
    expect(pricedCart.discountTotal).toBe(1000);
    expect(pricedCart.shippingTotal).toBe(500);
    // 5% tax on (9000 + 500) = 475 -> total = 9975
    expect(pricedCart.taxTotal).toBe(475);
    expect(pricedCart.total).toBe(9975);

    // 3. Complete cart via Saga workflow
    const placedEvents: string[] = [];
    kernel.events.subscribe("order.placed", (p) => {
      placedEvents.push(p.orderId);
    });

    const completeRes = await kernel.app.request(`/store/carts/${createdCart.id}/complete`, {
      method: "POST",
    });
    expect(completeRes.status).toBe(201);
    const {
      data: { order },
    } = (await completeRes.json()) as { data: { order: OrderDTO } };
    expect(order.total).toBe(9975);
    expect(order.paymentStatus).toBe("authorized");
    expect(placedEvents).toEqual([order.id]);

    // Verify inventory was reserved (20 stocked, 2 reserved, 18 available)
    const invAfter = await kernel.modules.inventory.retrieveItem(invItem.id);
    expect(invAfter?.levels[0]?.reservedQuantity).toBe(2);
    expect(invAfter?.levels[0]?.availableQuantity).toBe(18);

    // 4. Admin captures payment -> status becomes "captured"
    const capRes = await kernel.app.request(`/admin/orders/${order.id}/capture`, {
      method: "POST",
      headers: { "x-zay-role": "store_manager" },
    });
    expect(capRes.status).toBe(200);
    const {
      data: { order: capturedOrder },
    } = (await capRes.json()) as { data: { order: OrderDTO } };
    expect(capturedOrder.paymentStatus).toBe("captured");

    // 5. Split fulfillment: ship 1 unit first -> partially_fulfilled, then ship 1 more -> fulfilled
    const orderItemId = order.items[0]!.id;
    const ful1Res = await kernel.app.request(`/admin/orders/${order.id}/fulfillments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
      body: JSON.stringify({
        locationId: warehouse.id,
        items: [{ orderItemId, quantity: 1 }],
      }),
    });
    expect(ful1Res.status).toBe(201);
    expect(
      ((await ful1Res.json()) as { data: { order: OrderDTO } }).data.order.fulfillmentStatus,
    ).toBe("partially_fulfilled");

    const ful2Res = await kernel.app.request(`/admin/orders/${order.id}/fulfillments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "fulfillment_staff" },
      body: JSON.stringify({
        locationId: warehouse.id,
        items: [{ orderItemId, quantity: 1 }],
      }),
    });
    expect(ful2Res.status).toBe(201);
    const { data: ful2Body } = (await ful2Res.json()) as { data: { order: OrderDTO } };
    expect(ful2Body.order.fulfillmentStatus).toBe("fulfilled");
    expect(ful2Body.order.fulfillments).toHaveLength(2);

    // 6. Partial refund (2000 cents) -> partially_refunded
    const refRes = await kernel.app.request(`/admin/orders/${order.id}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "store_manager" },
      body: JSON.stringify({ amount: 2000, reason: "Shipping delay credit" }),
    });
    expect(refRes.status).toBe(200);
    expect(((await refRes.json()) as { data: { order: OrderDTO } }).data.order.paymentStatus).toBe(
      "partially_refunded",
    );

    // 7. Return request on 1 item
    const retRes = await kernel.app.request(`/admin/orders/${order.id}/returns`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "store_manager" },
      body: JSON.stringify({
        items: [{ orderItemId, quantity: 1 }],
        reason: "Size exchange",
      }),
    });
    expect(retRes.status).toBe(201);

    await kernel.shutdown();
  });

  it("rolls back inventory reservations to 0 if payment authorization fails during completeCartWorkflow", async () => {
    const kernel = await createTestKernel();

    // Register a failing payment provider
    const failingPayment: PaymentProvider = {
      id: "failing-card",
      async authorize() {
        throw new Error("Card issuer declined transaction");
      },
      async capture() {
        throw new Error("unused");
      },
      async refund() {
        throw new Error("unused");
      },
      async cancel() {
        throw new Error("unused");
      },
      async getStatus() {
        return "error";
      },
    };
    kernel.providers.register("payment", failingPayment);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      paymentProviderIds: ["manual", "failing-card"],
    });
    const warehouse = await kernel.modules.stockLocation.create({ name: "WH" });
    const prodWf = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Limited Jacket",
      status: "published",
      variants: [{ title: "M", sku: "JKT-M", prices: [{ currencyCode: "usd", amount: 9000 }] }],
    });
    const variant = prodWf.output.product.variants[0]!;
    const inv = await kernel.modules.inventory.createItem({ sku: "JKT-M" });
    await kernel.modules.inventory.upsertLevel(inv.id, {
      locationId: warehouse.id,
      stockedQuantity: 5,
    });
    await kernel.linkRegistry.createLink(variantInventoryItemLink, variant.id, inv.id);

    const cart = await kernel.modules.cart.create({ regionId: region.id });
    await kernel.modules.cart.addLineItem(cart.id, { variantId: variant.id, quantity: 3 });

    const failRes = await kernel.app.request(`/store/carts/${cart.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentProviderId: "failing-card" }),
    });
    expect(failRes.status).toBe(400);

    // Inventory reservation MUST be compensated back to 0!
    const afterInv = await kernel.modules.inventory.retrieveItem(inv.id);
    expect(afterInv?.levels[0]?.reservedQuantity).toBe(0);
    expect(afterInv?.levels[0]?.availableQuantity).toBe(5);

    // Order-first sequencing: pending order is preserved as canceled & cart unlocked for retry
    const orders = await kernel.modules.order.list();
    expect(orders).toHaveLength(1);
    expect(orders[0]?.status).toBe("canceled");
    expect(orders[0]?.paymentStatus).toBe("canceled");
    const unlockedCart = await kernel.modules.cart.retrieve(cart.id);
    expect(unlockedCart?.completedAt).toBeNull();

    await kernel.shutdown();
  });

  it("passes canonical orderId to PaymentProvider.authorize and reconciles async webhooks idempotently", async () => {
    const kernel = await createTestKernel();

    let authorizedReferenceId: string | null = null;
    let existingOrderStatusAtAuth: string | null = null;

    const gatewayProvider: PaymentProvider = {
      id: "gateway-test",
      async authorize(input) {
        authorizedReferenceId = input.referenceId;
        const pendingOrder = await kernel.modules.order.retrieve(input.referenceId);
        existingOrderStatusAtAuth = pendingOrder?.status ?? null;

        return {
          transactionId: `tx_gw_${input.referenceId}`,
          status: "authorized",
          amount: input.amount,
          currencyCode: input.currencyCode,
        };
      },
      async capture(txId, amount = 0) {
        return { transactionId: txId, status: "captured", amount, currencyCode: "usd" };
      },
      async refund(txId, amount = 0) {
        return { transactionId: txId, status: "refunded", amount, currencyCode: "usd" };
      },
      async cancel(txId) {
        return { transactionId: txId, status: "canceled", amount: 0, currencyCode: "usd" };
      },
      async getStatus() {
        return "authorized";
      },
      async handleWebhook(rawBody) {
        return JSON.parse(rawBody) as {
          event: "captured" | "failed";
          externalTransactionId: string;
          amount?: number;
        };
      },
    };
    kernel.providers.register("payment", gatewayProvider);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      paymentProviderIds: ["manual", "gateway-test"],
    });
    const warehouse = await kernel.modules.stockLocation.create({ name: "WH-2" });
    const prodWf = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Studio Mug",
      status: "published",
      variants: [{ title: "White", sku: "MUG-W", prices: [{ currencyCode: "usd", amount: 2500 }] }],
    });
    const variant = prodWf.output.product.variants[0]!;
    const inv = await kernel.modules.inventory.createItem({ sku: "MUG-W" });
    await kernel.modules.inventory.upsertLevel(inv.id, {
      locationId: warehouse.id,
      stockedQuantity: 10,
    });
    await kernel.linkRegistry.createLink(variantInventoryItemLink, variant.id, inv.id);

    // Scenario A: Order exists before payment auth, and "captured" webhook reconciles idempotently
    const cart1 = await kernel.modules.cart.create({ regionId: region.id });
    await kernel.modules.cart.addLineItem(cart1.id, { variantId: variant.id, quantity: 2 });
    const c1Res = await kernel.app.request(`/store/carts/${cart1.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentProviderId: "gateway-test" }),
    });
    expect(c1Res.status).toBe(201);
    const {
      data: { order: order1 },
    } = (await c1Res.json()) as { data: { order: OrderDTO } };

    expect(authorizedReferenceId).toBe(order1.id);
    expect(existingOrderStatusAtAuth).toBe("pending");
    expect(order1.paymentStatus).toBe("authorized");

    const capturePayload = JSON.stringify({
      event: "captured",
      externalTransactionId: `tx_gw_${order1.id}`,
    });
    const wh1 = await kernel.app.request("/store/webhooks/payments/gateway-test", {
      method: "POST",
      body: capturePayload,
    });
    expect(wh1.status).toBe(200);
    // Replay duplicate webhook -> must NOT double-capture
    const wh1Replay = await kernel.app.request("/store/webhooks/payments/gateway-test", {
      method: "POST",
      body: capturePayload,
    });
    expect(wh1Replay.status).toBe(200);

    const hydrated1 = await kernel.modules.order.retrieve(order1.id);
    expect(hydrated1?.paymentStatus).toBe("captured");

    // Scenario B: Async "failed" webhook cancels order & releases reserved inventory
    const cart2 = await kernel.modules.cart.create({ regionId: region.id });
    await kernel.modules.cart.addLineItem(cart2.id, { variantId: variant.id, quantity: 3 });
    const c2Res = await kernel.app.request(`/store/carts/${cart2.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentProviderId: "gateway-test" }),
    });
    const {
      data: { order: order2 },
    } = (await c2Res.json()) as { data: { order: OrderDTO } };

    // Before webhook: 2 (order1) + 3 (order2) = 5 reserved
    expect((await kernel.modules.inventory.retrieveItem(inv.id))?.levels[0]?.reservedQuantity).toBe(
      5,
    );

    const whFail = await kernel.app.request("/store/webhooks/payments/gateway-test", {
      method: "POST",
      body: JSON.stringify({
        event: "failed",
        externalTransactionId: `tx_gw_${order2.id}`,
      }),
    });
    expect(whFail.status).toBe(200);

    const canceledOrder2 = await kernel.modules.order.retrieve(order2.id);
    expect(canceledOrder2?.status).toBe("canceled");
    expect(canceledOrder2?.paymentStatus).toBe("canceled");
    // 3 units from failed order2 released cleanly (only order1's 2 remain reserved)
    expect((await kernel.modules.inventory.retrieveItem(inv.id))?.levels[0]?.reservedQuantity).toBe(
      2,
    );

    await kernel.shutdown();
  });
});
