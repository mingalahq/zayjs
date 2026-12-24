import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const inventoryItems = pgTable(
  "inventory_item",
  {
    id: text("id").primaryKey(),
    sku: text("sku").unique(),
    title: text("title"),
    description: text("description"),
    requiresShipping: boolean("requires_shipping").notNull().default(true),
    weight: integer("weight"),
    hsCode: text("hs_code"),
    originCountry: text("origin_country"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [index("idx_inventory_item_sku").on(table.sku)],
);

/**
 * Location stock level — `locationId` intentionally has NO cross-module FK to `stock_location`
 * to maintain strict domain isolation.
 */
export const inventoryLevels = pgTable(
  "inventory_level",
  {
    id: text("id").primaryKey(),
    inventoryItemId: text("inventory_item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "cascade" }),
    locationId: text("location_id").notNull(),
    stockedQuantity: integer("stocked_quantity").notNull().default(0),
    reservedQuantity: integer("reserved_quantity").notNull().default(0),
    incomingQuantity: integer("incoming_quantity").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_inventory_level_item_loc").on(table.inventoryItemId, table.locationId),
    index("idx_inventory_level_loc").on(table.locationId),
    // `reserved > stocked` stays legal: backordered reservations exceed on-hand stock.
    check("ck_inventory_level_stocked_non_negative", sql`${table.stockedQuantity} >= 0`),
    check("ck_inventory_level_reserved_non_negative", sql`${table.reservedQuantity} >= 0`),
    check("ck_inventory_level_incoming_non_negative", sql`${table.incomingQuantity} >= 0`),
  ],
);

export const reservationItems = pgTable(
  "reservation_item",
  {
    id: text("id").primaryKey(),
    inventoryItemId: text("inventory_item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "cascade" }),
    locationId: text("location_id").notNull(),
    lineItemId: text("line_item_id"),
    quantity: integer("quantity").notNull(),
    description: text("description"),
    allowBackorder: boolean("allow_backorder").notNull().default(false),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_reservation_item_inv").on(table.inventoryItemId),
    index("idx_reservation_item_inv_loc").on(table.inventoryItemId, table.locationId),
    index("idx_reservation_item_line").on(table.lineItemId),
    check("ck_reservation_item_quantity_positive", sql`${table.quantity} > 0`),
  ],
);

/** Stock movement applied for one shipment line at one location. */
export interface ShipmentCommitmentRecord {
  inventoryItemId: string;
  locationId: string;
  lineItemId: string | null;
  /** Units shipped. */
  quantity: number;
  /** Units released from reservations. */
  consumedFromReservation: number;
  /**
   * Units actually removed from on-hand stock; lower than `quantity` for backorders.
   * Absent on commitments recorded before this ledger existed.
   */
  stockDecremented?: number;
}

/**
 * One row per shipment, so the primary key guarantees stock is committed at most once.
 * `shipmentId` intentionally has NO cross-module FK to `fulfillment`.
 */
export const inventoryShipmentCommitments = pgTable("inventory_shipment_commitment", {
  shipmentId: text("shipment_id").primaryKey(),
  status: text("status").$type<"committed" | "restored">().notNull().default("committed"),
  records: jsonb("records").$type<ShipmentCommitmentRecord[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inventoryTables = {
  inventoryItems,
  inventoryLevels,
  reservationItems,
  inventoryShipmentCommitments,
};
