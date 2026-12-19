import type { CheckoutAddressDTO, FulfillmentItemSnapshot, GeoZoneDTO } from "@zay/types";
import { boolean, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const fulfillments = pgTable(
  "fulfillment",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id").notNull(),
    locationId: text("location_id"),
    externalShipmentId: text("external_shipment_id"),
    trackingNumber: text("tracking_number"),
    status: text("status").notNull().default("created"),
    items: jsonb("items").$type<FulfillmentItemSnapshot[]>().notNull().default([]),
    shippingAddress: jsonb("shipping_address").$type<CheckoutAddressDTO>(),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_fulfillment_status").on(table.status),
    index("idx_fulfillment_location").on(table.locationId),
  ],
);

export const shippingProfiles = pgTable("shipping_profile", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull().default("custom"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const fulfillmentSets = pgTable("fulfillment_set", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull().default("shipping"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const serviceZones = pgTable(
  "service_zone",
  {
    id: text("id").primaryKey(),
    fulfillmentSetId: text("fulfillment_set_id")
      .notNull()
      .references(() => fulfillmentSets.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    geoZones: jsonb("geo_zones").$type<GeoZoneDTO[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_service_zone_fset").on(table.fulfillmentSetId)],
);

export const shippingOptions = pgTable(
  "shipping_option",
  {
    id: text("id").primaryKey(),
    serviceZoneId: text("service_zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "cascade" }),
    shippingProfileId: text("shipping_profile_id").references(() => shippingProfiles.id, {
      onDelete: "set null",
    }),
    providerId: text("provider_id").notNull().default("flat-rate"),
    name: text("name").notNull(),
    priceType: text("price_type").notNull().default("flat"),
    amount: integer("amount").notNull().default(0),
    currencyCode: text("currency_code").notNull().default("usd"),
    minSubtotal: integer("min_subtotal"),
    maxSubtotal: integer("max_subtotal"),
    isReturn: boolean("is_return").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_shipping_option_zone").on(table.serviceZoneId),
    index("idx_shipping_option_currency").on(table.currencyCode),
  ],
);

export const fulfillmentTables = {
  fulfillments,
  shippingProfiles,
  fulfillmentSets,
  serviceZones,
  shippingOptions,
};
