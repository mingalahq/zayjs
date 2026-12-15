import {
  PostgresOrderLifecycleRepository,
  salesChannelStockLocationLink,
  variantInventoryItemLink,
} from "@zay/db/internal";
import { afterEach, describe, expect, it } from "vitest";
import type { ZayKernel } from "#kernel/types";
import {
  createTestDbClient,
  createTestZayKernel,
  type ZayKernelTestHandle,
} from "../helpers/test-db.js";

async function seedExchangeFixture(kernel: ZayKernelTestHandle) {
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
    name: "Main Warehouse",
  });
  await kernel.linkRegistry.createLink(salesChannelStockLocationLink, channel.id, warehouse.id);

  const prodA = await kernel.workflows.execute(kernel.createProductsWorkflow, {
    title: "Basic Shirt",
    status: "published",
    salesChannelIds: [channel.id],
    variants: [
      {
        title: "Size M",
        sku: "SHIRT-M",
        prices: [{ currencyCode: "usd", amount: 2000 }],
      },
    ],
  });
  const varA = prodA.output.product.variants[0]!;
  const invA = await kernel.modules.inventory.createItem({
    sku: "SHIRT-M",
    title: "Basic Shirt",
  });
  await kernel.modules.inventory.upsertLevel(invA.id, {
    locationId: warehouse.id,
    stockedQuantity: 10,
  });
  await kernel.linkRegistry.createLink(variantInventoryItemLink, varA.id, invA.id);

  const prodB = await kernel.workflows.execute(kernel.createProductsWorkflow, {
    title: "Premium Jacket",
    status: "published",
    salesChannelIds: [channel.id],
    variants: [
      {
        title: "Size L",
        sku: "JKT-L",
        prices: [{ currencyCode: "usd", amount: 5000 }],
      },
    ],
  });
  const varB = prodB.output.product.variants[0]!;
  const invB = await kernel.modules.inventory.createItem({
    sku: "JKT-L",
    title: "Premium Jacket",
  });
  await kernel.modules.inventory.upsertLevel(invB.id, {
    locationId: warehouse.id,
    stockedQuantity: 5,
  });
  await kernel.linkRegistry.createLink(variantInventoryItemLink, varB.id, invB.id);

  const cart = await kernel.modules.cart.create({
    regionId: region.id,
    salesChannelId: channel.id,
    email: "exchange@example.com",
  });
  await kernel.modules.cart.addLineItem(cart.id, {
    variantId: varA.id,
    quantity: 1,
  });

  const checkout = await kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
    cartId: cart.id,
  });
  const paymentId = checkout.output.paymentCollection.payments[0]!.id;
  await kernel.modules.payment.capturePayment(paymentId);

  return {
    order: checkout.output.order,
    paymentId,
    varA,
    varB,
    invB,
    warehouse,
  };
}

describe("exchange & claim Saga workflows", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("executes positive-difference exchange and reserves replacement inventory", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const { order, varB, invB, warehouse } = await seedExchangeFixture(kernel);
    const orderItem = order.items[0]!;

    const exRun = await kernel.workflows.execute(kernel.coreWorkflows.createOrderExchange, {
      orderId: order.id,
      returnItems: [{ orderItemId: orderItem.id, quantity: 1 }],
      additionalItems: [{ variantId: varB.id, quantity: 1, locationId: warehouse.id }],
    });

    expect(exRun.output.differenceAmount).toBe(3000);
    expect(exRun.output.paymentCollectionId).toBeTruthy();

    const itemB = await kernel.modules.inventory.retrieveItem(invB.id);
    const levelB = itemB?.levels.find((l) => l.locationId === warehouse.id);
    expect(levelB?.reservedQuantity).toBe(1);
  });

  it("compensates exchange return if replacement inventory allocation fails", async () => {
    const dbClient = await createTestDbClient();
    const kernel = await createTestZayKernel({}, { dbClient, silentNotifications: true });
    kernels.push(kernel);
    const { order, varB, warehouse } = await seedExchangeFixture(kernel);
    const orderItem = order.items[0]!;

    // Request 99 jackets when only 5 are in stock
    await expect(
      kernel.workflows.execute(kernel.coreWorkflows.createOrderExchange, {
        orderId: order.id,
        returnItems: [{ orderItemId: orderItem.id, quantity: 1 }],
        additionalItems: [{ variantId: varB.id, quantity: 99, locationId: warehouse.id }],
      }),
    ).rejects.toThrow();

    const orderLifecycleRepo = new PostgresOrderLifecycleRepository(dbClient.db);
    const exchanges = await orderLifecycleRepo.listExchanges(order.id);
    expect(exchanges).toHaveLength(0);
  });

  it("executes order claim with refund settlement cleanly", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const { order, paymentId } = await seedExchangeFixture(kernel);
    const orderItem = order.items[0]!;

    const claimRun = await kernel.workflows.execute(kernel.coreWorkflows.createOrderClaim, {
      orderId: order.id,
      type: "refund",
      paymentId,
      refundAmount: 1000,
      claimItems: [{ orderItemId: orderItem.id, quantity: 1, reason: "damaged" }],
    });

    expect(claimRun.output.refundAmount).toBe(1000);
    expect(claimRun.output.type).toBe("refund");
  });
});
