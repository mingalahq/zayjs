import type { CheckoutAddressDTO } from "@zay/types";
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const carts = pgTable(
  "cart",
  {
    id: text("id").primaryKey(),
    regionId: text("region_id").notNull(),
    salesChannelId: text("sales_channel_id"),
    customerId: text("customer_id"),
    email: text("email"),
    currencyCode: text("currency_code").notNull(),
    shippingAddress: jsonb("shipping_address").$type<CheckoutAddressDTO>(),
    billingAddress: jsonb("billing_address").$type<CheckoutAddressDTO>(),
    promoCodes: jsonb("promo_codes").$type<string[]>().notNull().default([]),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [index("idx_cart_customer").on(table.customerId)],
);

export const cartLineItems = pgTable(
  "cart_line_item",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    variantId: text("variant_id").notNull(),
    title: text("title").notNull(),
    variantTitle: text("variant_title"),
    sku: text("sku"),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull().default(1),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_cart_line_item_cart").on(table.cartId),
    uniqueIndex("idx_cart_line_item_cart_variant").on(table.cartId, table.variantId),
  ],
);

export const cartShippingMethods = pgTable(
  "cart_shipping_method",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    name: text("name").notNull(),
    amount: integer("amount").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_cart_shipping_cart").on(table.cartId)],
);

export const cartTables = {
  carts,
  cartLineItems,
  cartShippingMethods,
};
