import {
  boolean,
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
  ],
);

export const inventoryTables = {
  inventoryItems,
  inventoryLevels,
  reservationItems,
};
