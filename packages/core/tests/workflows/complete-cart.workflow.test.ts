import { salesChannelStockLocationLink, variantInventoryItemLink } from "@zay/db/internal";
import type { PaymentProvider } from "@zay/types";
import { afterEach, describe, expect, it } from "vitest";
import type { ZayKernel } from "#kernel/types";
import { createTestZayKernel, type ZayKernelTestHandle } from "../helpers/test-db.js";

async function seedCheckoutFixture(kernel: ZayKernelTestHandle) {
  const region = await kernel.modules.region.create({
    name: "US",
    currencyCode: "usd",
    taxInclusive: false,
    paymentProviderIds: ["manual", "flaky_pay"],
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
    title: "Zay Studio Tee",
    status: "published",
    salesChannelIds: [channel.id],
    variants: [
      {
        title: "Black / M",
        sku: "TEE-M",
        prices: [{ currencyCode: "usd", amount: 2500 }],
      },
    ],
  });
  const variant = prodWf.output.product.variants[0]!;

  const invItem = await kernel.modules.inventory.createItem({
    sku: "TEE-M",
    title: "Zay Studio Tee",
  });
  await kernel.modules.inventory.upsertLevel(invItem.id, {
    locationId: warehouse.id,
    stockedQuantity: 10,
  });
  await kernel.linkRegistry.createLink(variantInventoryItemLink, variant.id, invItem.id);

  const cart = await kernel.modules.cart.create({
    regionId: region.id,
    salesChannelId: channel.id,
    email: "buyer@example.com",
  });

  await kernel.modules.cart.addLineItem(cart.id, {
    variantId: variant.id,
    quantity: 2,
  });

  return { region, channel, warehouse, variant, invItem, cart };
}

describe("completeCart Saga workflow", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("completes cart successfully, reserves inventory, authorizes payment, and creates order", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const { cart, invItem, warehouse } = await seedCheckoutFixture(kernel);

    const run = await kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
      cartId: cart.id,
    });

    expect(run.output.order.total).toBe(5250);
    expect(run.output.reservationIds).toHaveLength(1);

    const item = await kernel.modules.inventory.retrieveItem(invItem.id);
    const level = item?.levels.find((l) => l.locationId === warehouse.id);
    expect(level?.reservedQuantity).toBe(2);
    expect(level?.availableQuantity).toBe(8);
  });

  it("compensates LIFO (releases inventory, cancels order, unlocks cart) on payment failure and allows retry", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);

    const flakyProvider: PaymentProvider = {
      id: "flaky_pay",
      async authorize() {
        throw new Error("Gateway timeout");
      },
      async capture(transactionId: string, amount?: number) {
        return { transactionId, status: "captured", amount: amount ?? 0, currencyCode: "usd" };
      },
      async refund(transactionId: string, amount: number) {
        return { transactionId, status: "refunded", amount, currencyCode: "usd" };
      },
      async cancel(transactionId: string) {
        return { transactionId, status: "canceled", amount: 0, currencyCode: "usd" };
      },
      async getStatus() {
        return "canceled";
      },
    };
    kernel.providers.register("payment", flakyProvider);

    const { cart, invItem, warehouse } = await seedCheckoutFixture(kernel);

    await expect(
      kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
        cartId: cart.id,
        paymentProviderId: "flaky_pay",
      }),
    ).rejects.toThrow("Gateway timeout");

    // Inventory reservation must be rolled back completely
    const itemAfterFail = await kernel.modules.inventory.retrieveItem(invItem.id);
    const levelAfterFail = itemAfterFail?.levels.find((l) => l.locationId === warehouse.id);
    expect(levelAfterFail?.reservedQuantity).toBe(0);
    expect(levelAfterFail?.availableQuantity).toBe(10);

    // Cart must be unlocked so retrying with default manual provider succeeds
    const retryRun = await kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
      cartId: cart.id,
    });
    expect(retryRun.output.order.total).toBe(5250);
  });

  it("rejects empty cart without creating orders or inventory reservations", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      taxInclusive: false,
      countries: [{ iso2: "us", iso3: "usa", name: "United States" }],
    });
    const emptyCart = await kernel.modules.cart.create({ regionId: region.id });

    await expect(
      kernel.workflows.execute(kernel.coreWorkflows.completeCart, { cartId: emptyCart.id }),
    ).rejects.toThrow();

    const orders = await kernel.modules.order.list();
    expect(orders).toHaveLength(0);
  });

  it("enforces HTTP Idempotency-Key replay on /store/carts/:id/complete without double reserving", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const { cart, invItem, warehouse } = await seedCheckoutFixture(kernel);

    const firstRes = await kernel.app.request(`/store/carts/${cart.id}/complete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "checkout-idem-key-1",
      },
      body: JSON.stringify({}),
    });
    expect(firstRes.status).toBe(201);
    const { data: firstBody } = (await firstRes.json()) as {
      data: { order: { id: string } };
    };

    const replayRes = await kernel.app.request(`/store/carts/${cart.id}/complete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "checkout-idem-key-1",
      },
      body: JSON.stringify({}),
    });
    expect(replayRes.status).toBe(201);
    expect(replayRes.headers.get("X-Idempotency-Replayed")).toBe("true");
    const { data: replayBody } = (await replayRes.json()) as {
      data: { order: { id: string } };
    };
    expect(replayBody.order.id).toBe(firstBody.order.id);

    const item = await kernel.modules.inventory.retrieveItem(invItem.id);
    const level = item?.levels.find((l) => l.locationId === warehouse.id);
    expect(level?.reservedQuantity).toBe(2);
  });
});
