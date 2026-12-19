import { index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const paymentCollections = pgTable("payment_collection", {
  id: text("id").primaryKey(),
  currencyCode: text("currency_code").notNull(),
  amount: integer("amount").notNull(),
  authorizedAmount: integer("authorized_amount").notNull().default(0),
  capturedAmount: integer("captured_amount").notNull().default(0),
  refundedAmount: integer("refunded_amount").notNull().default(0),
  status: text("status").notNull().default("not_paid"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const payments = pgTable(
  "payment",
  {
    id: text("id").primaryKey(),
    paymentCollectionId: text("payment_collection_id")
      .notNull()
      .references(() => paymentCollections.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    externalTransactionId: text("external_transaction_id").notNull(),
    currencyCode: text("currency_code").notNull(),
    amount: integer("amount").notNull(),
    capturedAmount: integer("captured_amount").notNull().default(0),
    refundedAmount: integer("refunded_amount").notNull().default(0),
    status: text("status").notNull().default("authorized"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_payment_collection").on(table.paymentCollectionId),
    index("idx_payment_external_tx").on(table.externalTransactionId),
  ],
);

export const paymentRefunds = pgTable(
  "payment_refund",
  {
    id: text("id").primaryKey(),
    paymentId: text("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_payment_refund_payment").on(table.paymentId)],
);

export const paymentTables = {
  paymentCollections,
  payments,
  paymentRefunds,
};
