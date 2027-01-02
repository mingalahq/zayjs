import type { CheckoutAddressDTO, DraftOrderItemDTO } from "@zay/types";
import { generateEntityId } from "../id.js";
import { draftOrders, orderEvents, orderItems, orders } from "../schemas/index.js";
import { SEED_DRAFT_ORDER_COUNT, SEED_ORDER_COUNT } from "./fixtures.js";
import { insertInChunks, type OrderSeedDeps, type SeedDb } from "./types.js";

function resolveSeedOrderStatuses(orderIndex: number): {
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  fulfilledRatio: number;
} {
  const bucket = orderIndex % 20;

  if (bucket < 13) {
    return {
      status: "completed",
      paymentStatus: "captured",
      fulfillmentStatus: "delivered",
      fulfilledRatio: 1,
    };
  }

  if (bucket < 18) {
    return {
      status: "pending",
      paymentStatus: "authorized",
      fulfillmentStatus: "not_fulfilled",
      fulfilledRatio: 0,
    };
  }

  return {
    status: "canceled",
    paymentStatus: "canceled",
    fulfillmentStatus: "canceled",
    fulfilledRatio: 0,
  };
}

async function seedOrders(db: SeedDb, deps: OrderSeedDeps): Promise<void> {
  const existingOrders = await db.select({ id: orders.id }).from(orders);
  if (existingOrders.length >= SEED_ORDER_COUNT) {
    return;
  }

  const remainingOrdersCount = SEED_ORDER_COUNT - existingOrders.length;
  const nowTimestampMs = Date.now();
  const orderRows: Array<typeof orders.$inferInsert> = [];
  const itemRows: Array<typeof orderItems.$inferInsert> = [];
  const eventRows: Array<typeof orderEvents.$inferInsert> = [];

  for (let orderIndex = 0; orderIndex < remainingOrdersCount; orderIndex++) {
    const orderId = generateEntityId("ord");
    const region = deps.regions[orderIndex % deps.regions.length]!;
    const customer = deps.customers[orderIndex % deps.customers.length]!;
    const orderStatuses = resolveSeedOrderStatuses(orderIndex);
    const itemCount = (orderIndex % 3) + 1;
    const createdAt = new Date(
      nowTimestampMs - (remainingOrdersCount - orderIndex) * 4 * 60 * 60 * 1000,
    );

    let subtotal = 0;

    for (let itemIndex = 0; itemIndex < itemCount; itemIndex++) {
      const product = deps.products[(orderIndex * 3 + itemIndex) % deps.products.length]!;
      const unitPrice = product.pricesByCurrency[region.currencyCode] ?? 5000;
      const quantity = (itemIndex % 2) + 1;
      const lineSubtotal = unitPrice * quantity;
      subtotal += lineSubtotal;

      itemRows.push({
        id: generateEntityId("oi"),
        orderId,
        productId: product.productId,
        variantId: product.variantId,
        title: product.title,
        variantTitle: product.variantTitle,
        sku: product.sku,
        unitPrice,
        quantity,
        fulfilledQuantity: orderStatuses.fulfilledRatio === 1 ? quantity : 0,
        returnedQuantity: 0,
        subtotal: lineSubtotal,
      });
    }

    const discountTotal = orderIndex % 5 === 0 ? Math.round(subtotal * 0.1) : 0;
    const shippingTotal = region.currencyCode === "mmk" ? 3000 : 500;
    const taxTotal = Math.round((subtotal - discountTotal) * 0.05);
    const total = subtotal - discountTotal + shippingTotal + taxTotal;

    const shippingAddress: CheckoutAddressDTO = {
      firstName: customer.firstName,
      lastName: customer.lastName,
      address1: `${20 + (orderIndex % 80)} Commerce Ave`,
      city: customer.city,
      countryCode: customer.countryCode,
      postalCode: `11${100 + (orderIndex % 90)}`,
    };

    orderRows.push({
      id: orderId,
      status: orderStatuses.status,
      paymentStatus: orderStatuses.paymentStatus,
      fulfillmentStatus: orderStatuses.fulfillmentStatus,
      regionId: region.id,
      salesChannelId: deps.defaultChannelId,
      customerId: customer.id,
      email: customer.email,
      currencyCode: region.currencyCode,
      subtotal,
      discountTotal,
      shippingTotal,
      taxTotal,
      total,
      shippingAddress,
      billingAddress: shippingAddress,
      createdAt,
      updatedAt: createdAt,
    });

    eventRows.push({
      id: generateEntityId("oevt"),
      orderId,
      type: "order.placed",
      actor: customer.email,
      message: "Order placed",
      createdAt,
    });
  }

  await insertInChunks(orderRows, (chunk) => db.insert(orders).values(chunk));
  await insertInChunks(itemRows, (chunk) => db.insert(orderItems).values(chunk));
  await insertInChunks(eventRows, (chunk) => db.insert(orderEvents).values(chunk));
  console.info(`[Seed] Seeded ${orderRows.length} orders (${itemRows.length} line items)`);
}

async function seedDraftOrders(db: SeedDb, deps: OrderSeedDeps): Promise<void> {
  const existingDrafts = await db.select({ id: draftOrders.id }).from(draftOrders);
  if (existingDrafts.length >= SEED_DRAFT_ORDER_COUNT) {
    return;
  }

  const remainingDraftsCount = SEED_DRAFT_ORDER_COUNT - existingDrafts.length;
  const draftRows: Array<typeof draftOrders.$inferInsert> = [];

  for (let draftIndex = 0; draftIndex < remainingDraftsCount; draftIndex++) {
    const region = deps.regions[draftIndex % deps.regions.length]!;
    const customer = deps.customers[draftIndex % deps.customers.length]!;
    const product = deps.products[(draftIndex * 7) % deps.products.length]!;
    const unitPrice = product.pricesByCurrency[region.currencyCode] ?? 5000;
    const quantity = (draftIndex % 3) + 1;
    const subtotal = unitPrice * quantity;
    const shippingTotal = region.currencyCode === "mmk" ? 3000 : 500;
    const taxTotal = Math.round(subtotal * 0.05);

    const items: DraftOrderItemDTO[] = [
      {
        id: generateEntityId("doi"),
        productId: product.productId,
        variantId: product.variantId,
        title: product.title,
        variantTitle: product.variantTitle,
        sku: product.sku,
        unitPrice,
        quantity,
        subtotal,
      },
    ];

    draftRows.push({
      id: generateEntityId("dord"),
      status: "open",
      regionId: region.id,
      salesChannelId: deps.defaultChannelId,
      customerId: customer.id,
      email: customer.email,
      currencyCode: region.currencyCode,
      items,
      shippingAddress: {
        firstName: customer.firstName,
        lastName: customer.lastName,
        address1: `${50 + draftIndex} Studio St`,
        city: customer.city,
        countryCode: customer.countryCode,
      },
      shippingTotal,
      subtotal,
      taxTotal,
      total: subtotal + shippingTotal + taxTotal,
      note: `Seeded draft order #${draftIndex + 1}`,
    });
  }

  await db.insert(draftOrders).values(draftRows);
  console.info(`[Seed] Seeded ${draftRows.length} draft orders`);
}

export async function seedOrdersAndDrafts(db: SeedDb, deps: OrderSeedDeps): Promise<void> {
  if (deps.products.length === 0 || deps.regions.length === 0 || deps.customers.length === 0) {
    return;
  }

  await seedOrders(db, deps);
  await seedDraftOrders(db, deps);
}
