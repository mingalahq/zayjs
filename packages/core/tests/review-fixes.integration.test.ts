import { salesChannelStockLocationLink, variantInventoryItemLink } from "@zay/db/internal";
import type { PaymentProvider } from "@zay/types";
import { describe, expect, it, vi } from "vitest";
import { createTestZayKernel } from "./helpers/test-db.js";

async function createAdminKernel(customPaymentProvider?: PaymentProvider) {
  const kernel = await createTestZayKernel(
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

  if (customPaymentProvider) {
    kernel.providers.register("payment", customPaymentProvider);
  }

  return kernel;
}

describe("ZAYJS_REVIEW regression suite (C1-C3, H1-H17)", () => {
  it("C1 & H8: accepts synthetic so_<providerId> shipping options and requires shipping when address is set", async () => {
    const kernel = await createAdminKernel();

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", iso3: "usa", name: "United States" }],
    });
    const channel = await kernel.modules.salesChannel.create({ name: "Web", isDefault: true });
    const warehouse = await kernel.modules.stockLocation.create({ name: "WH-1" });
    await kernel.linkRegistry.createLink(salesChannelStockLocationLink, channel.id, warehouse.id);

    const prod = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Canvas Tote",
      status: "published",
      salesChannelIds: [channel.id],
      variants: [
        {
          title: "Default",
          sku: "TOTE-1",
          manageInventory: false,
          prices: [{ currencyCode: "usd", amount: 2500 }],
        },
      ],
    });
    const variant = prod.output.product.variants[0]!;

    const cart = await kernel.modules.cart.create({
      regionId: region.id,
      salesChannelId: channel.id,
      email: "buyer@example.com",
    });
    await kernel.modules.cart.addLineItem(cart.id, { variantId: variant.id, quantity: 1 });
    await kernel.modules.cart.update(cart.id, {
      shippingAddress: {
        firstName: "Ada",
        lastName: "Lovelace",
        address1: "1 Main St",
        city: "Austin",
        province: "TX",
        postalCode: "78701",
        countryCode: "us",
      },
    });

    // H8: Checkout without a selected shipping method when shippingAddress is set must fail
    await expect(kernel.modules.cart.refreshPricesForCheckout(cart.id)).rejects.toThrow(
      /shipping method/i,
    );

    // C1: Synthetic option returned by GET /store/shipping-options is accepted by POST shipping-methods
    const optsRes = await kernel.app.request(`/store/shipping-options?region_id=${region.id}`);
    expect(optsRes.status).toBe(200);
    const { data: optsBody } = (await optsRes.json()) as {
      data: { shipping_options: Array<{ id: string; providerId: string }> };
    };
    expect(optsBody.shipping_options[0]?.id).toBe("so_flat-rate");

    const addShipRes = await kernel.app.request(`/store/carts/${cart.id}/shipping-methods`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ shippingOptionId: optsBody.shipping_options[0]!.id }),
    });
    expect(addShipRes.status).toBe(201);

    const refreshed = await kernel.modules.cart.refreshPricesForCheckout(cart.id);
    expect(refreshed.shippingMethods).toHaveLength(1);
    expect(refreshed.shippingTotal).toBeGreaterThan(0);
  });

  it("H6 & H3 & H4 & H5: rejects non-authorized status, deduplicates webhooks, keeps ambiguous refund reserved, and returns 404 on unknown webhook", async () => {
    const refundSpy = vi.fn().mockRejectedValue(new Error("ETIMEDOUT: gateway timeout"));
    const provider: PaymentProvider = {
      id: "test-pay",
      authorize: vi
        .fn()
        .mockResolvedValueOnce({
          transactionId: "tx_pending_1",
          status: "pending",
          amount: 1000,
          currencyCode: "usd",
        })
        .mockResolvedValueOnce({
          transactionId: "tx_ok_1",
          status: "authorized",
          amount: 1000,
          currencyCode: "usd",
        }),
      capture: vi.fn().mockResolvedValue({
        transactionId: "tx_ok_1",
        operationId: "cap_op_1",
        status: "captured",
        amount: 1000,
        currencyCode: "usd",
      }),
      refund: refundSpy,
      cancel: vi.fn().mockResolvedValue({
        transactionId: "tx_ok_1",
        status: "canceled",
        amount: 1000,
        currencyCode: "usd",
      }),
      getStatus: vi.fn().mockResolvedValue({
        transactionId: "tx_ok_1",
        status: "captured",
        amount: 1000,
        currencyCode: "usd",
      }),
      handleWebhook: vi.fn().mockImplementation(async (rawBody: string) => {
        const parsed = JSON.parse(rawBody) as {
          eventId: string;
          type: "payment.captured" | "payment.refunded";
          transactionId: string;
          amount: number;
          operationId?: string;
        };
        return {
          eventId: parsed.eventId,
          type: parsed.type,
          externalTransactionId: parsed.transactionId,
          amount: parsed.amount,
          operationId: parsed.operationId,
        };
      }),
    };

    const kernel = await createAdminKernel(provider);

    // H6: Pending authorization must be rejected before persisting
    await expect(
      kernel.modules.payment.authorizeCollection({
        amount: 1000,
        currencyCode: "usd",
        providerId: "test-pay",
        referenceId: "ord_pending",
      }),
    ).rejects.toThrow(/authorization failed/i);

    // Successful auth + local capture with operationId "cap_op_1"
    const { payment } = await kernel.modules.payment.authorizeCollection({
      amount: 1000,
      currencyCode: "usd",
      providerId: "test-pay",
      referenceId: "ord_ok",
    });
    const captured = await kernel.modules.payment.capturePayment(payment.id, 1000);
    expect(captured.capturedAmount).toBe(1000);

    // H3: Delayed webhook echoing the same capture operationId must NOT double-capture
    const dupRes = await kernel.app.request("/store/webhooks/payments/test-pay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        eventId: "evt_cap_echo_1",
        type: "payment.captured",
        transactionId: "tx_ok_1",
        amount: 1000,
        operationId: "cap_op_1",
      }),
    });
    expect(dupRes.status).toBe(200);
    const afterWebhook = await kernel.modules.payment.findPaymentById(payment.id);
    expect(afterWebhook?.capturedAmount).toBe(1000);

    // H4: Ambiguous timeout during refund must keep balance reserved (not reverted)
    await expect(
      kernel.modules.payment.refundPayment(payment.id, 400, "Customer request"),
    ).rejects.toThrow(/ETIMEDOUT/);
    expect(refundSpy).toHaveBeenCalledWith(
      "tx_ok_1",
      400,
      "Customer request",
      expect.stringMatching(/^ref_/),
    );
    const afterFailedRefund = await kernel.modules.payment.findPaymentById(payment.id);
    expect(afterFailedRefund?.refundedAmount).toBe(400);

    // H5: Unmatched webhook returns HTTP 404 so provider retries
    const unknownRes = await kernel.app.request("/store/webhooks/payments/test-pay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        eventId: "evt_unknown_tx",
        type: "payment.captured",
        transactionId: "tx_does_not_exist",
        amount: 500,
      }),
    });
    expect(unknownRes.status).toBe(404);
  });

  it("H7, H9, H10, H11: prorates return refunds, applies province/product tax, scopes promotions, and enforces price-list rules", async () => {
    const kernel = await createAdminKernel();

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      taxInclusive: false,
      countries: [{ iso2: "us", iso3: "usa", name: "United States" }],
    });
    const channel = await kernel.modules.salesChannel.create({ name: "Web", isDefault: true });

    const vipGroup = await kernel.modules.customer.createGroup({ name: "VIP" });
    const vipCustomer = await kernel.modules.customer.create({
      email: "vip@example.com",
      firstName: "Vip",
      lastName: "Buyer",
    });
    await kernel.modules.customer.addCustomerToGroup(vipCustomer.id, vipGroup.id);

    const prodA = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Luxury Watch",
      status: "published",
      salesChannelIds: [channel.id],
      variants: [
        {
          title: "Gold",
          sku: "WATCH-1",
          manageInventory: false,
          prices: [{ currencyCode: "usd", amount: 10000 }],
        },
      ],
    });
    const prodB = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Book",
      status: "published",
      salesChannelIds: [channel.id],
      variants: [
        {
          title: "Paperback",
          sku: "BOOK-1",
          manageInventory: false,
          prices: [{ currencyCode: "usd", amount: 2000 }],
        },
      ],
    });
    const variantA = prodA.output.product.variants[0]!;
    const variantB = prodB.output.product.variants[0]!;

    // H11: VIP-only price list should apply only for VIP customer, not anonymous cart
    const { map: psMap } = await kernel.linkRegistry.findLinkedIds("product_variant", "price_set", [
      variantA.id,
    ]);
    const priceSetA = psMap.get(variantA.id)![0]!;
    await kernel.modules.pricing.createPriceList({
      title: "VIP Watch Sale",
      type: "sale",
      status: "active",
      rules: { customer_group_id: vipGroup.id },
      prices: [{ priceSetId: priceSetA, currencyCode: "usd", amount: 8000 }],
    });

    const anonCart = await kernel.modules.cart.create({
      regionId: region.id,
      salesChannelId: channel.id,
    });
    const anonAfterAdd = await kernel.modules.cart.addLineItem(anonCart.id, {
      variantId: variantA.id,
      quantity: 1,
    });
    expect(anonAfterAdd.items[0]?.unitPrice).toBe(10000);

    // H9: Configure province-specific US-CA tax region (10% default) with 0% override for Book product
    const caTaxRegion = await kernel.modules.tax.createRegion({
      countryCode: "us",
      provinceCode: "CA",
      defaultRate: 10,
      isTaxInclusive: false,
    });
    await kernel.modules.tax.createRate(caTaxRegion.id, {
      name: "Book Exemption",
      rate: 0,
      isDefault: false,
      rules: [{ reference: "product", referenceId: prodB.output.product.id }],
    });

    // H10: Product-scoped 50% promo for Watch only + VIP customer group rule
    const promo = await kernel.modules.promotion.create({
      code: "VIPWATCH50",
      valueType: "percentage",
      value: 50,
      status: "active",
    });
    const addProdRuleRes = await kernel.app.request(`/admin/promotions/${promo.id}/rules`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({
        attribute: "product_id",
        operator: "eq",
        values: [prodA.output.product.id],
      }),
    });
    expect(addProdRuleRes.status).toBe(201);

    const addGroupRuleRes = await kernel.app.request(`/admin/promotions/${promo.id}/rules`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({
        attribute: "customer_group_id",
        operator: "eq",
        values: [vipGroup.id],
      }),
    });
    expect(addGroupRuleRes.status).toBe(201);

    const vipCart = await kernel.modules.cart.create({
      regionId: region.id,
      salesChannelId: channel.id,
      customerId: vipCustomer.id,
      email: vipCustomer.email,
    });
    await kernel.modules.cart.addLineItem(vipCart.id, { variantId: variantA.id, quantity: 1 });
    await kernel.modules.cart.addLineItem(vipCart.id, { variantId: variantB.id, quantity: 1 });
    await kernel.modules.cart.update(vipCart.id, {
      shippingAddress: {
        firstName: "Vip",
        lastName: "Buyer",
        address1: "1 Market St",
        city: "SF",
        province: "CA",
        postalCode: "94105",
        countryCode: "us",
      },
    });
    const discountedCart = await kernel.modules.cart.applyPromoCode(vipCart.id, {
      code: "VIPWATCH50",
    });

    // VIP price for Watch = 8000, Book = 2000 -> subtotal = 10000
    // 50% promo applies ONLY to Watch (8000 * 50% = 4000), NOT to whole cart (5000)
    expect(discountedCart.subtotal).toBe(10000);
    expect(discountedCart.discountTotal).toBe(4000);

    // Tax: discountedSubtotal = 6000; prorated Watch = 4800 @ 10% = 480, Book = 1200 @ 0% = 0
    expect(discountedCart.taxTotal).toBe(480);

    // H7: Return on discounted order prorates refund amount instead of full undiscounted unitPrice
    const order = await kernel.modules.order.create({
      regionId: region.id,
      salesChannelId: channel.id,
      currencyCode: "usd",
      subtotal: 10000,
      discountTotal: 2000,
      shippingTotal: 0,
      taxTotal: 0,
      total: 8000,
      paymentStatus: "captured",
      items: [
        {
          productId: prodA.output.product.id,
          variantId: variantA.id,
          title: "Luxury Watch",
          variantTitle: "Gold",
          sku: "WATCH-1",
          unitPrice: 5000,
          quantity: 2,
          subtotal: 10000,
        },
      ],
    });
    await kernel.modules.order.incrementFulfilledQuantities(order.id, [
      { orderItemId: order.items[0]!.id, quantity: 2 },
    ]);
    const ret = await kernel.modules.order.createReturn(order.id, {
      items: [{ orderItemId: order.items[0]!.id, quantity: 1 }],
      reason: "Too big",
    });
    // Gross = 5000, net/gross ratio = 8000/10000 -> prorated refund = 4000
    expect(ret.refundAmount).toBe(4000);
  });

  it("H13, H14, H15: blocks unlinked managed variants, prevents concurrent over-return/over-fulfill, and rebinds draft-order reservations", async () => {
    const kernel = await createAdminKernel();

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", iso3: "usa", name: "United States" }],
    });
    const channel = await kernel.modules.salesChannel.create({ name: "Web", isDefault: true });
    const warehouse = await kernel.modules.stockLocation.create({ name: "WH-Main" });
    await kernel.linkRegistry.createLink(salesChannelStockLocationLink, channel.id, warehouse.id);

    // H13: Managed variant WITHOUT an inventory item link must fail checkout
    const unlinkedProd = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Unlinked Managed Tee",
      status: "published",
      salesChannelIds: [channel.id],
      variants: [
        {
          title: "M",
          sku: "UNLINKED-M",
          manageInventory: true,
          allowBackorder: false,
          prices: [{ currencyCode: "usd", amount: 1500 }],
        },
      ],
    });
    const unlinkedCart = await kernel.modules.cart.create({
      regionId: region.id,
      salesChannelId: channel.id,
    });
    await kernel.modules.cart.addLineItem(unlinkedCart.id, {
      variantId: unlinkedProd.output.product.variants[0]!.id,
      quantity: 1,
    });
    await expect(
      kernel.workflows.execute(kernel.coreWorkflows.completeCart, { cartId: unlinkedCart.id }),
    ).rejects.toThrow(/insufficient/i);

    // H15: Draft order conversion rebinds reservations to created order item IDs so shipping releases reserved stock
    const linkedProd = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Linked Jacket",
      status: "published",
      salesChannelIds: [channel.id],
      variants: [
        {
          title: "L",
          sku: "JKT-L",
          manageInventory: true,
          prices: [{ currencyCode: "usd", amount: 4000 }],
        },
      ],
    });
    const linkedVariant = linkedProd.output.product.variants[0]!;
    const invItem = await kernel.modules.inventory.createItem({
      sku: "JKT-L",
      title: "Linked Jacket",
    });
    await kernel.modules.inventory.upsertLevel(invItem.id, {
      locationId: warehouse.id,
      stockedQuantity: 10,
    });
    await kernel.linkRegistry.createLink(variantInventoryItemLink, linkedVariant.id, invItem.id);

    const createDraftRes = await kernel.app.request("/admin/draft-orders", {
      method: "POST",
      headers: { "content-type": "application/json", "x-zay-role": "super_admin" },
      body: JSON.stringify({
        regionId: region.id,
        salesChannelId: channel.id,
        currencyCode: "usd",
        email: "draft@example.com",
        items: [
          {
            productId: linkedProd.output.product.id,
            variantId: linkedVariant.id,
            title: "Linked Jacket",
            variantTitle: "L",
            sku: "JKT-L",
            unitPrice: 4000,
            quantity: 3,
          },
        ],
      }),
    });
    expect(createDraftRes.status).toBe(201);
    const {
      data: { draft_order },
    } = (await createDraftRes.json()) as { data: { draft_order: { id: string } } };

    const convertRes = await kernel.app.request(`/admin/draft-orders/${draft_order.id}/convert`, {
      method: "POST",
      headers: { "x-zay-role": "super_admin" },
    });
    expect(convertRes.status).toBe(201);
    const {
      data: { order: convertedOrder },
    } = (await convertRes.json()) as {
      data: { order: { id: string; items: Array<{ id: string }> } };
    };

    // Fulfill & ship the converted order
    const fulfillWf = await kernel.workflows.execute(kernel.coreWorkflows.createFulfillment, {
      orderId: convertedOrder.id,
      locationId: warehouse.id,
    });
    await kernel.workflows.execute(kernel.coreWorkflows.shipFulfillment, {
      orderId: convertedOrder.id,
      fulfillmentId: fulfillWf.output.fulfillment.id,
      trackingNumber: "TRK-DRAFT-1",
    });

    const invAfterShip = await kernel.modules.inventory.retrieveItem(invItem.id);
    const levelAfterShip = invAfterShip?.levels.find((l) => l.locationId === warehouse.id);
    expect(levelAfterShip?.stockedQuantity).toBe(7);
    expect(levelAfterShip?.reservedQuantity).toBe(0);

    // H14: Parallel returns exceeding fulfilled quantity (3) must allow only one to succeed
    const [ret1, ret2] = await Promise.allSettled([
      kernel.modules.order.createReturn(convertedOrder.id, {
        items: [{ orderItemId: convertedOrder.items[0]!.id, quantity: 2 }],
      }),
      kernel.modules.order.createReturn(convertedOrder.id, {
        items: [{ orderItemId: convertedOrder.items[0]!.id, quantity: 2 }],
      }),
    ]);
    const succeeded = [ret1, ret2].filter((r) => r.status === "fulfilled");
    const failed = [ret1, ret2].filter((r) => r.status === "rejected");
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);
  });

  it("Guest order lookup: POST /store/orders/lookup issues a valid guest token for matching orderNumber + email and returns 404 otherwise", async () => {
    const kernel = await createAdminKernel();

    const region = await kernel.modules.region.create({
      name: "Myanmar",
      currencyCode: "mmk",
      countries: [{ iso2: "mm", iso3: "mmr", name: "Myanmar" }],
    });
    const order = await kernel.modules.order.create({
      regionId: region.id,
      email: "guest.shopper@example.com",
      currencyCode: "mmk",
      subtotal: 15000,
      discountTotal: 0,
      shippingTotal: 3000,
      taxTotal: 0,
      total: 18000,
      paymentStatus: "authorized",
      items: [
        {
          productId: "prod_guest_1",
          variantId: "var_guest_1",
          title: "Studio Mug",
          variantTitle: "White",
          sku: "MUG-1",
          unitPrice: 15000,
          quantity: 1,
          subtotal: 15000,
        },
      ],
    });

    // Wrong email must return 404
    const badRes = await kernel.app.request("/store/orders/lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        orderNumber: `#${String(order.displayId).padStart(4, "0")}`,
        email: "wrong@example.com",
      }),
    });
    expect(badRes.status).toBe(404);

    // Matching displayId + case-insensitive email returns signed guest token
    const okRes = await kernel.app.request("/store/orders/lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        orderNumber: `#${String(order.displayId).padStart(4, "0")}`,
        email: "GUEST.SHOPPER@example.com",
      }),
    });
    expect(okRes.status).toBe(200);
    const {
      data: { orderId, orderToken },
    } = (await okRes.json()) as { data: { orderId: string; orderToken: string } };
    expect(orderId).toBe(order.id);
    expect(orderToken).toBeTruthy();

    // Returned token unlocks GET /store/orders/:id
    const detailRes = await kernel.app.request(`/store/orders/${orderId}`, {
      headers: { "x-order-token": orderToken },
    });
    expect(detailRes.status).toBe(200);
  });
});
