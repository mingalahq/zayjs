import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const taxRegions = pgTable(
  "tax_region",
  {
    id: text("id").primaryKey(),
    countryCode: text("country_code").notNull(),
    provinceCode: text("province_code"),
    defaultRate: doublePrecision("default_rate").notNull().default(0),
    isTaxInclusive: boolean("is_tax_inclusive").notNull().default(false),
    providerId: text("provider_id").notNull().default("system"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_tax_region_country_province").on(table.countryCode, table.provinceCode),
    uniqueIndex("uq_tax_region_country_default")
      .on(table.countryCode)
      .where(sql`${table.provinceCode} IS NULL`),
  ],
);

export const taxRates = pgTable(
  "tax_rate",
  {
    id: text("id").primaryKey(),
    taxRegionId: text("tax_region_id")
      .notNull()
      .references(() => taxRegions.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code"),
    rate: doublePrecision("rate").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    isCombinable: boolean("is_combinable").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_tax_rate_region").on(table.taxRegionId)],
);

export const taxRateRules = pgTable(
  "tax_rate_rule",
  {
    id: text("id").primaryKey(),
    taxRateId: text("tax_rate_id")
      .notNull()
      .references(() => taxRates.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(),
    referenceId: text("reference_id").notNull(),
  },
  (table) => [index("idx_tax_rate_rule_rate").on(table.taxRateId)],
);

export const taxTables = {
  taxRegions,
  taxRates,
  taxRateRules,
};
