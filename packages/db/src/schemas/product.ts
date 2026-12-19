import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const productTypes = pgTable("product_type", {
  id: text("id").primaryKey(),
  value: text("value").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const productTags = pgTable("product_tag", {
  id: text("id").primaryKey(),
  value: text("value").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const productCollections = pgTable("product_collection", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  handle: text("handle").notNull().unique(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const productCategories = pgTable(
  "product_category",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    handle: text("handle").notNull().unique(),
    parentCategoryId: text("parent_category_id"),
    rank: integer("rank").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    isInternal: boolean("is_internal").notNull().default(false),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [index("idx_product_category_parent").on(table.parentCategoryId)],
);

export const products = pgTable(
  "product",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    handle: text("handle").notNull().unique(),
    description: text("description"),
    status: text("status").notNull().default("draft"),
    thumbnail: text("thumbnail"),
    collectionId: text("collection_id").references(() => productCollections.id, {
      onDelete: "set null",
    }),
    typeId: text("type_id").references(() => productTypes.id, {
      onDelete: "set null",
    }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_product_status").on(table.status),
    index("idx_product_collection").on(table.collectionId),
    index("idx_product_type").on(table.typeId),
    index("idx_product_created_at").on(table.createdAt),
    index("idx_product_updated_at").on(table.updatedAt),
  ],
);

export const productCategoryProducts = pgTable(
  "product_category_product",
  {
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    productCategoryId: text("product_category_id")
      .notNull()
      .references(() => productCategories.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.productCategoryId] }),
    index("idx_product_category_product_cat").on(table.productCategoryId),
  ],
);

export const productOptions = pgTable(
  "product_option",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    values: jsonb("values").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_product_option_product").on(table.productId)],
);

export const productVariants = pgTable(
  "product_variant",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sku: text("sku"),
    barcode: text("barcode"),
    options: jsonb("options").$type<Record<string, string>>().notNull().default({}),
    manageInventory: boolean("manage_inventory").notNull().default(true),
    allowBackorder: boolean("allow_backorder").notNull().default(false),
    variantRank: integer("variant_rank").notNull().default(0),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_product_variant_product").on(table.productId),
    index("idx_product_variant_sku").on(table.sku),
  ],
);

export const productImages = pgTable(
  "product_image",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    alt: text("alt"),
    rank: integer("rank").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_product_image_product").on(table.productId)],
);

export const productTagProducts = pgTable(
  "product_tag_product",
  {
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    productTagId: text("product_tag_id")
      .notNull()
      .references(() => productTags.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.productId, table.productTagId] })],
);

export const productTables = {
  productTypes,
  productTags,
  productCollections,
  productCategories,
  products,
  productCategoryProducts,
  productTagProducts,
  productImages,
  productOptions,
  productVariants,
};
