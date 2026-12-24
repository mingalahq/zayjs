import {
  type OrderClaimDTO,
  type OrderDTO,
  type OrderExchangeDTO,
  WorkflowExecutionError,
} from "@zay/types";
import { describe, expect, it, vi } from "vitest";
import { createTestZayKernel } from "./helpers/test-db.js";

function createTestKernel() {
  return createTestZayKernel(
    {},
    {
      silentNotifications: true,
      authMiddleware: async (c, next) => {
        const role = c.req.header("x-zay-role");
        c.set("principal", role ? { id: "usr_admin", roles: [role] } : null);
        await next();
      },
    },
  );
}

describe("Warehouse Allocation, Shipment Decrement, Exchanges & Claims", () => {
  it("allocates stock by SalesChannel <-> StockLocation priority, splits when needed, and decrements stockedQuantity on shipment", async () => {
    const kernel = await createTestKernel();
    const { region, salesChannel, stockLocation, inventory, cart, fulfillment } = kernel.modules;

    const mm = await region.create({
      name: "Myanmar",
      currencyCode: "mmk",
      taxInclusive: true,
      automaticTaxes: true,
      countries: [{ iso2: "mm", name: "Myanmar" }],
    });
    const sc = await salesChannel.create({ name: "Web", isDefault: true });
    const whPrimary = await stockLocation.create({ name: "Yangon Main (Priority 1)" });
    const whSecondary = await stockLocation.create({ name: "Mandalay Hub (Priority 2)" });

    // Link Mandalay first chronologically, then Yangon with higher priority (1 < 2)
    await kernel.app.request(`/admin/stock-locations/${whSecondary.id}/sales-channels`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({ add: [{ salesChannelId: sc.id, priority: 2 }] }),
    });
    await kernel.app.request(`/admin/stock-locations/${whPrimary.id}/sales-channels`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({ add: [{ salesChannelId: sc.id, priority: 1 }] }),
    });

    const created = await kernel.workflows.execute(kernel.coreWorkflows.createProducts, {
      title: "Laphet Tea",
      status: "published",
      salesChannelIds: [sc.id],
      variants: [{ title: "100g", sku: "LP-100", prices: [{ currencyCode: "mmk", amount: 5000 }] }],
    });
    const variant = created.output.product.variants[0]!;

    const invItem = await inventory.createItem({ sku: "LP-100", title: "Laphet Tea" });
    await kernel.linkRegistry.createLink(
      "link_product_variant_inventory_item",
      variant.id,
      invItem.id,
    );

    // Primary warehouse holds 3 units, secondary holds 4 units (neither single warehouse fits 5, combined 7 fits)
    await inventory.upsertLevel(invItem.id, { locationId: whPrimary.id, stockedQuantity: 3 });
    await inventory.upsertLevel(invItem.id, { locationId: whSecondary.id, stockedQuantity: 4 });

    // First verify Priority 1 (Yangon) wins over Priority 2 (Mandalay) for a 2-unit order even though Mandalay was linked first
    const priorityCart = await cart.create({
      regionId: mm.id,
      salesChannelId: sc.id,
      email: "priority@example.com",
    });
    await cart.addLineItem(priorityCart.id, { variantId: variant.id, quantity: 2 });
    await kernel.workflows.execute(kernel.coreWorkflows.completeCart, { cartId: priorityCart.id });
    const priorityResList = await inventory.listReservations({ inventoryItemId: invItem.id });
    expect(priorityResList).toHaveLength(1);
    expect(priorityResList[0]?.locationId).toBe(whPrimary.id);
    // Re-top up whPrimary to 3 available (5 stocked, 2 reserved = 3 available) so split test next has 3 avail in Primary + 4 avail in Secondary
    await inventory.upsertLevel(invItem.id, { locationId: whPrimary.id, stockedQuantity: 5 });

    // Cart ordering 5 units splits across Priority 1 (3 remaining available) + Priority 2 (2)
    const c = await cart.create({
      regionId: mm.id,
      salesChannelId: sc.id,
      email: "buyer@example.com",
    });
    await cart.addLineItem(c.id, { variantId: variant.id, quantity: 5 });

    const checkout = await kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
      cartId: c.id,
    });
    const order = checkout.output.order;

    // Verify split reservations: Yangon now has initial 2 + split 3 = 5 reserved, Mandalay has 2 reserved
    const allRes = await inventory.listReservations({ inventoryItemId: invItem.id });
    const ygnRes = allRes.filter((r) => r.locationId === whPrimary.id);
    const mdyRes = allRes.filter((r) => r.locationId === whSecondary.id);
    expect(ygnRes.reduce((s, r) => s + r.quantity, 0)).toBe(5);
    expect(mdyRes.reduce((s, r) => s + r.quantity, 0)).toBe(2);

    // Partial fulfillment (2 units) from Yangon, shipped via HTTP admin route -> decrements stockedQuantity 5 -> 3 & reserved 5 -> 3
    const fulRes = await kernel.workflows.execute(kernel.coreWorkflows.createFulfillment, {
      orderId: order.id,
      locationId: whPrimary.id,
      items: [{ orderItemId: order.items[0]!.id, quantity: 2 }],
    });
    const shipRes = await kernel.app.request(
      `/admin/orders/${order.id}/fulfillments/${fulRes.output.fulfillment.id}/ship`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-zay-role": "super_admin" },
        body: JSON.stringify({ trackingNumber: "YGN-001" }),
      },
    );
    expect(shipRes.status).toBe(200);

    // Repeating ship is idempotent and does NOT double-decrement
    await fulfillment.markShipped(fulRes.output.fulfillment.id, undefined, order.id);

    const invAfterPartialShip = await inventory.retrieveItem(invItem.id);
    const primaryLevel = invAfterPartialShip?.levels.find((l) => l.locationId === whPrimary.id);
    expect(primaryLevel?.stockedQuantity).toBe(3);
    expect(primaryLevel?.reservedQuantity).toBe(3);
    expect(primaryLevel?.availableQuantity).toBe(0);

    await kernel.shutdown();
  });

  it("processes Exchanges with positive/negative price-difference settlement and Damage/Missing-Item Claims", async () => {
    const kernel = await createTestKernel();
    const { region, salesChannel, stockLocation, inventory, cart } = kernel.modules;

    const mm = await region.create({
      name: "Myanmar",
      currencyCode: "mmk",
      taxInclusive: true,
      automaticTaxes: true,
      countries: [{ iso2: "mm", name: "Myanmar" }],
    });
    const sc = await salesChannel.create({ name: "Web", isDefault: true });
    const wh = await stockLocation.create({ name: "Central Warehouse" });
    await kernel.linkRegistry.createLink("link_sales_channel_stock_location", sc.id, wh.id);

    const created = await kernel.workflows.execute(kernel.coreWorkflows.createProducts, {
      title: "Cotton Shirt",
      status: "published",
      salesChannelIds: [sc.id],
      variants: [
        { title: "Size M", sku: "SHIRT-M", prices: [{ currencyCode: "mmk", amount: 10000 }] },
        {
          title: "Size L (Premium)",
          sku: "SHIRT-L",
          prices: [{ currencyCode: "mmk", amount: 15000 }],
        },
      ],
    });
    const varM = created.output.product.variants[0]!;
    const varL = created.output.product.variants[1]!;

    const invM = await inventory.createItem({ sku: "SHIRT-M" });
    const invL = await inventory.createItem({ sku: "SHIRT-L" });
    await kernel.linkRegistry.createLink("link_product_variant_inventory_item", varM.id, invM.id);
    await kernel.linkRegistry.createLink("link_product_variant_inventory_item", varL.id, invL.id);
    await inventory.upsertLevel(invM.id, { locationId: wh.id, stockedQuantity: 10 });
    await inventory.upsertLevel(invL.id, { locationId: wh.id, stockedQuantity: 5 });

    // Customer buys 2x Size M (20,000 MMK)
    const c = await cart.create({
      regionId: mm.id,
      salesChannelId: sc.id,
      email: "ko@example.com",
    });
    await cart.addLineItem(c.id, { variantId: varM.id, quantity: 2 });
    const checkout = await kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
      cartId: c.id,
    });
    const order = checkout.output.order as OrderDTO;

    // 1. Exchange 1x Size M (10,000) for 1x Size L (15,000) -> +5,000 difference payment collection
    const exchRes = await kernel.app.request(`/admin/orders/${order.id}/exchanges`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({
        returnItems: [{ orderItemId: order.items[0]!.id, quantity: 1, reason: "Too tight" }],
        additionalItems: [{ variantId: varL.id, quantity: 1 }],
        note: "Upgrade to Size L",
      }),
    });
    expect(exchRes.status).toBe(201);
    const {
      data: { exchange },
    } = (await exchRes.json()) as { data: { exchange: OrderExchangeDTO } };
    expect(exchange.differenceAmount).toBe(5000);
    expect(exchange.paymentCollectionId).toBeTruthy();
    expect(exchange.fulfillmentId).toBeTruthy();
    expect(exchange.status).toBe("shipped");

    // Replacement variant Size L is reserved cleanly (available 5 -> 4)
    const invLAfter = await inventory.retrieveItem(invL.id);
    expect(invLAfter?.levels[0]?.availableQuantity).toBe(4);

    // Reject returning more than remaining quantity on the same line item
    const overExchange = await kernel.app.request(`/admin/orders/${order.id}/exchanges`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({
        returnItems: [{ orderItemId: order.items[0]!.id, quantity: 2 }],
        additionalItems: [{ variantId: varL.id, quantity: 1 }],
      }),
    });
    expect(overExchange.status).toBe(400);

    // 2. Claim for 1x missing/damaged Size M -> replace claim ships 1x Size M without restocking damaged item
    const claimRes = await kernel.app.request(`/admin/orders/${order.id}/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({
        type: "replace",
        claimItems: [
          {
            orderItemId: order.items[0]!.id,
            quantity: 1,
            reason: "damaged",
            note: "Torn sleeve on arrival",
          },
        ],
        note: "Free replacement shipment",
      }),
    });
    expect(claimRes.status).toBe(201);
    const {
      data: { claim },
    } = (await claimRes.json()) as { data: { claim: OrderClaimDTO } };
    expect(claim.type).toBe("replace");
    expect(claim.status).toBe("resolved");
    expect(claim.fulfillmentId).toBeTruthy();

    // Size M stock had 10 - 2 (initial cart reservation) - 1 (claim replacement reservation) = 7 available
    const invMAfterClaim = await inventory.retrieveItem(invM.id);
    expect(invMAfterClaim?.levels[0]?.availableQuantity).toBe(7);

    // Verify GET endpoints list both exchange and claim
    const listExch = await kernel.app.request(`/admin/orders/${order.id}/exchanges`, {
      headers: { "x-zay-role": "super_admin" },
    });
    expect(((await listExch.json()) as { data: { count: number } }).data.count).toBe(1);

    const listClaims = await kernel.app.request(`/admin/orders/${order.id}/claims`, {
      headers: { "x-zay-role": "super_admin" },
    });
    expect(((await listClaims.json()) as { data: { count: number } }).data.count).toBe(1);

    await kernel.shutdown();
  });

  it("keeps shipment unshipped on inventory error, compensates exchange return on downstream failure, and prevents concurrent oversell", async () => {
    const kernel = await createTestKernel();
    const {
      region,
      salesChannel,
      stockLocation,
      inventory,
      cart,
      fulfillment,
      order: orderService,
    } = kernel.modules;

    const mm = await region.create({
      name: "Myanmar",
      currencyCode: "mmk",
      taxInclusive: true,
      automaticTaxes: true,
      countries: [{ iso2: "mm", name: "Myanmar" }],
    });
    const sc = await salesChannel.create({ name: "Web", isDefault: true });
    const wh1 = await stockLocation.create({ name: "Warehouse A (Priority 1)" });
    const wh2 = await stockLocation.create({ name: "Warehouse B (Priority 2)" });
    await kernel.linkRegistry.createLink("link_sales_channel_stock_location", sc.id, wh1.id, {
      priority: 1,
    });
    await kernel.linkRegistry.createLink("link_sales_channel_stock_location", sc.id, wh2.id, {
      priority: 2,
    });

    const created = await kernel.workflows.execute(kernel.coreWorkflows.createProducts, {
      title: "Silk Scarf",
      status: "published",
      salesChannelIds: [sc.id],
      variants: [
        { title: "Red", sku: "SCARF-RED", prices: [{ currencyCode: "mmk", amount: 8000 }] },
        { title: "Blue", sku: "SCARF-BLUE", prices: [{ currencyCode: "mmk", amount: 8000 }] },
      ],
    });
    const varRed = created.output.product.variants[0]!;
    const varBlue = created.output.product.variants[1]!;

    const invRed = await inventory.createItem({ sku: "SCARF-RED" });
    const invBlue = await inventory.createItem({ sku: "SCARF-BLUE" });
    await kernel.linkRegistry.createLink(
      "link_product_variant_inventory_item",
      varRed.id,
      invRed.id,
    );
    await kernel.linkRegistry.createLink(
      "link_product_variant_inventory_item",
      varBlue.id,
      invBlue.id,
    );

    // Stock: 10 total Red across two warehouses (5 + 5), 5 Blue in wh1
    await inventory.upsertLevel(invRed.id, { locationId: wh1.id, stockedQuantity: 5 });
    await inventory.upsertLevel(invRed.id, { locationId: wh2.id, stockedQuantity: 5 });
    await inventory.upsertLevel(invBlue.id, { locationId: wh1.id, stockedQuantity: 5 });

    // 1. Concurrent checkouts: 3 carts each requesting 5 Red -> 2 succeed (5 wh1 + 5 wh2), 1 fails cleanly with 0 oversell
    const c1 = await cart.create({
      regionId: mm.id,
      salesChannelId: sc.id,
      email: "a@example.com",
    });
    const c2 = await cart.create({
      regionId: mm.id,
      salesChannelId: sc.id,
      email: "b@example.com",
    });
    const c3 = await cart.create({
      regionId: mm.id,
      salesChannelId: sc.id,
      email: "c@example.com",
    });
    await Promise.all([
      cart.addLineItem(c1.id, { variantId: varRed.id, quantity: 5 }),
      cart.addLineItem(c2.id, { variantId: varRed.id, quantity: 5 }),
      cart.addLineItem(c3.id, { variantId: varRed.id, quantity: 5 }),
    ]);

    const settled = await Promise.allSettled([
      kernel.workflows.execute(kernel.coreWorkflows.completeCart, { cartId: c1.id }),
      kernel.workflows.execute(kernel.coreWorkflows.completeCart, { cartId: c2.id }),
      kernel.workflows.execute(kernel.coreWorkflows.completeCart, { cartId: c3.id }),
    ]);
    const fulfilledOrders = settled.filter((r) => r.status === "fulfilled");
    const rejectedOrders = settled.filter((r) => r.status === "rejected");
    expect(fulfilledOrders).toHaveLength(2);
    expect(rejectedOrders).toHaveLength(1);

    const redInvAfter = await inventory.retrieveItem(invRed.id);
    expect(redInvAfter?.levels.every((l) => l.availableQuantity === 0)).toBe(true);

    // 2. Shipment failure recovery: if the stock commit fails, fulfillment stays "created" and retry completes cleanly
    const targetOrder = (
      fulfilledOrders[0] as PromiseFulfilledResult<{ output: { order: OrderDTO } }>
    ).value.output.order;
    const fulResult = await kernel.workflows.execute(kernel.coreWorkflows.createFulfillment, {
      orderId: targetOrder.id,
    });
    const commitSpy = vi
      .spyOn(inventory, "commitShipment")
      .mockRejectedValueOnce(new Error("Transient DB timeout"));

    await expect(
      fulfillment.markShipped(fulResult.output.fulfillment.id, "TRK-FAIL", targetOrder.id),
    ).rejects.toThrow(/Transient DB timeout/);

    // Must still be "created" (not silently marked shipped without inventory decrement!)
    const stillCreated = await fulfillment.retrieve(fulResult.output.fulfillment.id);
    expect(stillCreated?.status).toBe("created");
    expect(stillCreated?.metadata?.stockCommittedAt).toBeFalsy();

    commitSpy.mockRestore();
    const retryShip = await kernel.app.request(
      `/admin/orders/${targetOrder.id}/fulfillments/${fulResult.output.fulfillment.id}/ship`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-zay-role": "super_admin" },
        body: JSON.stringify({ trackingNumber: "TRK-OK" }),
      },
    );
    expect(retryShip.status).toBe(200);
    const shippedFul = await fulfillment.retrieve(fulResult.output.fulfillment.id);
    expect(shippedFul?.status).toBe("shipped");
    expect(shippedFul?.metadata?.stockCommittedAt).toBeTruthy();

    // 3. Exchange workflow LIFO compensation: downstream fulfillment error rolls back BOTH return and stock reservation
    const shipSpy = vi
      .spyOn(fulfillment, "createShipment")
      .mockRejectedValueOnce(new Error("Carrier offline"));

    await expect(
      kernel.workflows.execute(kernel.coreWorkflows.createOrderExchange, {
        orderId: targetOrder.id,
        returnItems: [{ orderItemId: targetOrder.items[0]!.id, quantity: 1 }],
        additionalItems: [{ variantId: varBlue.id, quantity: 1 }],
      }),
    ).rejects.toThrow(WorkflowExecutionError);

    shipSpy.mockRestore();

    // Return is canceled, returnedQuantity is restored to 0, and Blue stock returns to 5 available
    const afterRollbackOrder = await orderService.retrieve(targetOrder.id);
    expect(afterRollbackOrder?.items[0]?.returnedQuantity).toBe(0);
    expect(afterRollbackOrder?.returns.every((r) => r.status === "canceled")).toBe(true);
    const blueAfterRollback = await inventory.retrieveItem(invBlue.id);
    expect(blueAfterRollback?.levels[0]?.availableQuantity).toBe(5);

    await kernel.shutdown();
  });
});
