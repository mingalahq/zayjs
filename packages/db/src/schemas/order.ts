import type {
  CheckoutAddressDTO,
  DraftOrderItemDTO,
  OrderChangeActionDTO,
  OrderClaimItemDTO,
  OrderExchangeAdditionalItemDTO,
  OrderExchangeReturnItemDTO,
} from "@zay/types";
import { index, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const orders = pgTable(
  "order",
  {
    id: text("id").primaryKey(),
    displayId: serial("display_id").notNull(),
    status: text("status").notNull().default("pending"),
    paymentStatus: text("payment_status").notNull().default("authorized"),
    fulfillmentStatus: text("fulfillment_status").notNull().default("not_fulfilled"),
    regionId: text("region_id").notNull(),
    salesChannelId: text("sales_channel_id"),
    customerId: text("customer_id"),
    email: text("email"),
    currencyCode: text("currency_code").notNull(),
    subtotal: integer("subtotal").notNull().default(0),
    discountTotal: integer("discount_total").notNull().default(0),
    shippingTotal: integer("shipping_total").notNull().default(0),
    taxTotal: integer("tax_total").notNull().default(0),
    total: integer("total").notNull().default(0),
    shippingAddress: jsonb("shipping_address").$type<CheckoutAddressDTO>(),
    billingAddress: jsonb("billing_address").$type<CheckoutAddressDTO>(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_order_customer").on(table.customerId),
    index("idx_order_status").on(table.status),
    index("idx_order_display_id").on(table.displayId),
    index("idx_order_region").on(table.regionId),
    index("idx_order_sales_channel").on(table.salesChannelId),
    index("idx_order_created_at").on(table.createdAt),
    index("idx_order_updated_at").on(table.updatedAt),
  ],
);

export const orderItems = pgTable(
  "order_item",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    variantId: text("variant_id").notNull(),
    title: text("title").notNull(),
    variantTitle: text("variant_title"),
    sku: text("sku"),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    fulfilledQuantity: integer("fulfilled_quantity").notNull().default(0),
    returnedQuantity: integer("returned_quantity").notNull().default(0),
    subtotal: integer("subtotal").notNull(),
  },
  (table) => [index("idx_order_item_order").on(table.orderId)],
);

export const orderReturns = pgTable(
  "order_return",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    items: jsonb("items")
      .$type<Array<{ orderItemId: string; quantity: number }>>()
      .notNull()
      .default([]),
    refundAmount: integer("refund_amount").notNull().default(0),
    reason: text("reason"),
    status: text("status").notNull().default("requested"),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    restockedLocationId: text("restocked_location_id"),
    receivedItems:
      jsonb("received_items").$type<Array<{ orderItemId: string; quantity: number }>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_order_return_order").on(table.orderId)],
);

export const orderEvents = pgTable(
  "order_event",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    actor: text("actor"),
    message: text("message").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_order_event_order").on(table.orderId)],
);

export const returnReasons = pgTable("return_reason", {
  id: text("id").primaryKey(),
  value: text("value").notNull().unique(),
  label: text("label").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const refundReasons = pgTable("refund_reason", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const draftOrders = pgTable(
  "draft_order",
  {
    id: text("id").primaryKey(),
    displayId: serial("display_id").notNull(),
    status: text("status").notNull().default("open"),
    regionId: text("region_id").notNull(),
    salesChannelId: text("sales_channel_id"),
    customerId: text("customer_id"),
    email: text("email"),
    currencyCode: text("currency_code").notNull(),
    items: jsonb("items").$type<DraftOrderItemDTO[]>().notNull().default([]),
    shippingAddress: jsonb("shipping_address").$type<CheckoutAddressDTO>(),
    shippingTotal: integer("shipping_total").notNull().default(0),
    subtotal: integer("subtotal").notNull().default(0),
    taxTotal: integer("tax_total").notNull().default(0),
    total: integer("total").notNull().default(0),
    orderId: text("order_id"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_draft_order_status").on(table.status)],
);

export const orderChanges = pgTable(
  "order_change",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("requested"),
    actions: jsonb("actions").$type<OrderChangeActionDTO[]>().notNull().default([]),
    differenceAmount: integer("difference_amount").notNull().default(0),
    createdBy: text("created_by"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_order_change_order").on(table.orderId)],
);

export const orderExchanges = pgTable(
  "order_exchange",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("requested"),
    returnId: text("return_id"),
    fulfillmentId: text("fulfillment_id"),
    returnItems: jsonb("return_items").$type<OrderExchangeReturnItemDTO[]>().notNull().default([]),
    additionalItems: jsonb("additional_items")
      .$type<OrderExchangeAdditionalItemDTO[]>()
      .notNull()
      .default([]),
    differenceAmount: integer("difference_amount").notNull().default(0),
    paymentCollectionId: text("payment_collection_id"),
    refundId: text("refund_id"),
    note: text("note"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_order_exchange_order").on(table.orderId)],
);

export const orderClaims = pgTable(
  "order_claim",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    status: text("status").notNull().default("open"),
    claimItems: jsonb("claim_items").$type<OrderClaimItemDTO[]>().notNull().default([]),
    additionalItems: jsonb("additional_items")
      .$type<OrderExchangeAdditionalItemDTO[]>()
      .notNull()
      .default([]),
    refundAmount: integer("refund_amount").notNull().default(0),
    refundId: text("refund_id"),
    fulfillmentId: text("fulfillment_id"),
    note: text("note"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_order_claim_order").on(table.orderId)],
);

export const orderTables = {
  orders,
  orderItems,
  orderReturns,
  orderEvents,
  returnReasons,
  refundReasons,
  draftOrders,
  orderChanges,
  orderExchanges,
  orderClaims,
};
