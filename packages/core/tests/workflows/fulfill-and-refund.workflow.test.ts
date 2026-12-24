import {
  PostgresFulfillmentRepository,
  salesChannelStockLocationLink,
  variantInventoryItemLink,
} from "@zay/db/internal";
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

  async function createFulfillmentFixture() {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    kernels.push(kernel);
    const fixture = await createCompletedOrderFixture(kernel);
    const run = await kernel.workflows.execute(kernel.coreWorkflows.createFulfillment, {
      orderId: fixture.order.id,
      locationId: fixture.warehouse.id,
    });
    const readLevel = async () => {
      const item = await kernel.modules.inventory.retrieveItem(fixture.invItem.id);

      return item?.levels.find((level) => level.locationId === fixture.warehouse.id);
    };

    return { kernel, ...fixture, fulfillmentId: run.output.fulfillment.id, readLevel };
  }

  it("commits stock once when the same fulfillment is shipped concurrently", async () => {
    const { kernel, order, fulfillmentId, readLevel } = await createFulfillmentFixture();

    const runs = await Promise.all(
      Array.from({ length: 4 }, () =>
        kernel.workflows.execute(kernel.coreWorkflows.shipFulfillment, {
          orderId: order.id,
          fulfillmentId,
        }),
      ),
    );

    expect(runs.every((run) => run.output.status === "shipped")).toBe(true);
    expect(await readLevel()).toMatchObject({ stockedQuantity: 8, reservedQuantity: 0 });

    // Late compensation must not return stock that already left the warehouse
    await kernel.modules.fulfillment.rollbackStockForShipment(fulfillmentId);
    expect(await readLevel()).toMatchObject({ stockedQuantity: 8, reservedQuantity: 0 });
  });

  it("restores committed stock when an unshipped fulfillment is canceled", async () => {
    const { kernel, order, fulfillmentId, readLevel } = await createFulfillmentFixture();
    await kernel.modules.fulfillment.commitStockForShipment(fulfillmentId);
    expect(await readLevel()).toMatchObject({ stockedQuantity: 8, reservedQuantity: 0 });

    await kernel.modules.fulfillment.cancelFulfillment(fulfillmentId, order.id);

    expect(await readLevel()).toMatchObject({ stockedQuantity: 10, reservedQuantity: 2 });
  });

  it("restores stock when the fulfillment metadata write fails, then ships on retry", async () => {
    const { kernel, order, fulfillmentId, readLevel } = await createFulfillmentFixture();
    const spy = vi
      .spyOn(PostgresFulfillmentRepository.prototype, "updateMetadata")
      .mockRejectedValueOnce(new Error("Metadata write failed"));

    await expect(kernel.modules.fulfillment.commitStockForShipment(fulfillmentId)).rejects.toThrow(
      "Metadata write failed",
    );
    spy.mockRestore();
    expect(await readLevel()).toMatchObject({ stockedQuantity: 10, reservedQuantity: 2 });

    const shipped = await kernel.modules.fulfillment.markShipped(
      fulfillmentId,
      undefined,
      order.id,
    );
    expect(shipped?.status).toBe("shipped");
    expect(await readLevel()).toMatchObject({ stockedQuantity: 8, reservedQuantity: 0 });
  });

  it("does not recommit a fulfillment committed before the shipment ledger existed", async () => {
    const { kernel, fulfillmentId, readLevel } = await createFulfillmentFixture();
    const find = vi.spyOn(PostgresFulfillmentRepository.prototype, "findById");
    const original = await kernel.modules.fulfillment.retrieve(fulfillmentId);
    find.mockResolvedValueOnce({
      ...original!,
      metadata: { stockCommittedAt: "2026-01-01T00:00:00.000Z" },
    });

    const result = await kernel.modules.fulfillment.commitStockForShipment(fulfillmentId);
    find.mockRestore();

    expect(result.committed).toBe(false);
    expect(await readLevel()).toMatchObject({ stockedQuantity: 10, reservedQuantity: 2 });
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
