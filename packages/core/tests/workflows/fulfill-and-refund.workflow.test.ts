import { salesChannelStockLocationLink, variantInventoryItemLink } from "@zay/db/internal";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ZayKernel } from "#kernel/types";
import { createTestZayKernel, type ZayKernelTestHandle } from "../helpers/test-db.js";

async function createCompletedOrderFixture(kernel: ZayKernelTestHandle) {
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

  const prodWf = await kernel.workflows.execute(kernel.createProductsWorkflow, {
    title: "Canvas Backpack",
    status: "published",
    salesChannelIds: [channel.id],
    variants: [
      {
        title: "Olive",
        sku: "BAG-OLV",
        prices: [{ currencyCode: "usd", amount: 4000 }],
      },
    ],
  });
  const variant = prodWf.output.product.variants[0]!;

  const invItem = await kernel.modules.inventory.createItem({
    sku: "BAG-OLV",
    title: "Canvas Backpack",
  });
  await kernel.modules.inventory.upsertLevel(invItem.id, {
    locationId: warehouse.id,
    stockedQuantity: 10,
  });
  await kernel.linkRegistry.createLink(variantInventoryItemLink, variant.id, invItem.id);

  const cart = await kernel.modules.cart.create({
    regionId: region.id,
    salesChannelId: channel.id,
    email: "customer@example.com",
  });
  await kernel.modules.cart.addLineItem(cart.id, {
    variantId: variant.id,
    quantity: 2,
  });

  const checkout = await kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
    cartId: cart.id,
  });

  const paymentId = checkout.output.paymentCollection.payments[0]!.id;
  await kernel.modules.payment.capturePayment(paymentId);

  return {
    order: checkout.output.order,
    paymentId,
    invItem,
    warehouse,
  };
}

describe("fulfill & refund Saga workflows", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("creates fulfillment, ships it, and commits inventory stock", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const { order, invItem, warehouse } = await createCompletedOrderFixture(kernel);

    const fulRun = await kernel.workflows.execute(kernel.coreWorkflows.createFulfillment, {
      orderId: order.id,
      locationId: warehouse.id,
    });
    expect(fulRun.output.fulfillment.id).toBeDefined();

    const shipRun = await kernel.workflows.execute(kernel.coreWorkflows.shipFulfillment, {
      orderId: order.id,
      fulfillmentId: fulRun.output.fulfillment.id,
      trackingNumber: "TRK-12345",
    });
    expect(shipRun.output.status).toBe("shipped");

    const item = await kernel.modules.inventory.retrieveItem(invItem.id);
    const level = item?.levels.find((l) => l.locationId === warehouse.id);
    expect(level?.stockedQuantity).toBe(8);
    expect(level?.reservedQuantity).toBe(0);
    expect(level?.availableQuantity).toBe(8);
  });

  it("compensates committed shipment stock if transitionToShipped fails", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const { order, invItem, warehouse } = await createCompletedOrderFixture(kernel);

    const fulRun = await kernel.workflows.execute(kernel.coreWorkflows.createFulfillment, {
      orderId: order.id,
      locationId: warehouse.id,
    });

    const spy = vi
      .spyOn(kernel.modules.fulfillment, "transitionToShipped")
      .mockRejectedValueOnce(new Error("Carrier label API down"));

    await expect(
      kernel.workflows.execute(kernel.coreWorkflows.shipFulfillment, {
        orderId: order.id,
        fulfillmentId: fulRun.output.fulfillment.id,
        trackingNumber: "TRK-FAIL",
      }),
    ).rejects.toThrow("Carrier label API down");

    spy.mockRestore();

    // Stock commitment must be rolled back cleanly
    const item = await kernel.modules.inventory.retrieveItem(invItem.id);
    const level = item?.levels.find((l) => l.locationId === warehouse.id);
    expect(level?.stockedQuantity).toBe(10);
    expect(level?.reservedQuantity).toBe(2);
    expect(level?.availableQuantity).toBe(8);
  });

  it("supports partial and full refunds and rejects over-refunds", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const { order, paymentId } = await createCompletedOrderFixture(kernel);

    const partial = await kernel.workflows.execute(kernel.coreWorkflows.refundPayment, {
      orderId: order.id,
      paymentId,
      amount: 3000,
      reason: "Partial goodwill",
    });
    expect(partial.output.refund.amount).toBe(3000);

    await expect(
      kernel.workflows.execute(kernel.coreWorkflows.refundPayment, {
        orderId: order.id,
        paymentId,
        amount: 6000,
        reason: "Exceeds remaining balance",
      }),
    ).rejects.toThrow();

    const remaining = await kernel.workflows.execute(kernel.coreWorkflows.refundPayment, {
      orderId: order.id,
      paymentId,
      amount: 5400,
      reason: "Remaining balance",
    });
    expect(remaining.output.refund.amount).toBe(5400);

    const updatedOrder = await kernel.modules.order.retrieve(order.id);
    expect(updatedOrder?.paymentStatus).toBe("refunded");
  });
});
