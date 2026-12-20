import type { AuditLogDiff } from "@zay/types";
import { boolean, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const stores = pgTable("store", {
  id: text("id").primaryKey(),
  name: text("name").notNull().default("Zay Commerce"),
  defaultCurrencyCode: text("default_currency_code").notNull().default("usd"),
  supportedCurrencyCodes: jsonb("supported_currency_codes")
    .$type<string[]>()
    .notNull()
    .default(["usd", "mmk"]),
  defaultRegionId: text("default_region_id"),
  defaultSalesChannelId: text("default_sales_channel_id"),
  defaultLocationId: text("default_location_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const apiKeys = pgTable(
  "api_key",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    type: text("type").notNull().default("publishable"),
    token: text("token").notNull().unique(),
    redacted: text("redacted").notNull(),
    scopes: jsonb("scopes").$type<string[]>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdBy: text("created_by"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_api_key_token").on(table.token)],
);

export const idempotencyKeys = pgTable(
  "idempotency_key",
  {
    key: text("key").primaryKey(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    requestHash: text("request_hash").notNull(),
    status: text("status").notNull().default("in_progress"),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("idx_idempotency_expires").on(table.expiresAt)],
);

export const workflowExecutions = pgTable(
  "workflow_execution",
  {
    id: text("id").primaryKey(),
    workflowName: text("workflow_name").notNull(),
    status: text("status").notNull().default("running"),
    activeStep: text("active_step"),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    executedSteps: jsonb("executed_steps").$type<string[]>().notNull().default([]),
    compensations: jsonb("compensations")
      .$type<Array<{ stepName: string; status: "compensated" | "failed"; error?: string }>>()
      .notNull()
      .default([]),
    errorMessage: text("error_message"),
    durationMs: integer("duration_ms"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_workflow_exec_name").on(table.workflowName),
    index("idx_workflow_exec_status").on(table.status),
    index("idx_workflow_exec_created_at").on(table.createdAt),
    index("idx_workflow_exec_status_heartbeat").on(table.status, table.lastHeartbeatAt),
  ],
);

export const workflowStepExecutions = pgTable(
  "workflow_step_execution",
  {
    id: text("id").primaryKey(),
    executionId: text("execution_id")
      .notNull()
      .references(() => workflowExecutions.id, { onDelete: "cascade" }),
    stepName: text("step_name").notNull(),
    stepIndex: integer("step_index").notNull(),
    status: text("status").notNull().default("running"),
    inputSnapshot: jsonb("input_snapshot"),
    outputSnapshot: jsonb("output_snapshot"),
    compensateInput: jsonb("compensate_input"),
    attempt: integer("attempt").notNull().default(1),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_wf_step_exec_run").on(table.executionId, table.stepIndex),
    index("idx_wf_step_exec_status").on(table.status),
  ],
);

export const eventOutbox = pgTable(
  "event_outbox",
  {
    id: text("id").primaryKey(),
    eventName: text("event_name").notNull(),
    payload: jsonb("payload"),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_event_outbox_status_retry").on(table.status, table.nextRetryAt),
    index("idx_event_outbox_created_at").on(table.createdAt),
  ],
);

export const webhookEndpoints = pgTable(
  "webhook_endpoint",
  {
    id: text("id").primaryKey(),
    url: text("url").notNull(),
    events: jsonb("events").$type<string[]>().notNull().default([]),
    secret: text("secret").notNull(),
    redactedSecret: text("redacted_secret").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_webhook_active").on(table.isActive)],
);

export const staffInvites = pgTable(
  "staff_invite",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    roleId: text("role_id").notNull(),
    token: text("token").notNull().unique(),
    invitedBy: text("invited_by"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_staff_invite_email").on(table.email),
    index("idx_staff_invite_token").on(table.token),
  ],
);

export const auditLogs = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"),
    actorEmail: text("actor_email"),
    actorType: text("actor_type").notNull().default("admin"),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    resourceLabel: text("resource_label"),
    diff: jsonb("diff").$type<AuditLogDiff>(),
    requestId: text("request_id"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_audit_log_resource_created").on(
      table.resourceType,
      table.resourceId,
      table.createdAt,
    ),
    index("idx_audit_log_actor_created").on(table.actorId, table.createdAt),
    index("idx_audit_log_action_created").on(table.action, table.createdAt),
    index("idx_audit_log_created_at").on(table.createdAt),
  ],
);

export const platformTables = {
  stores,
  apiKeys,
  idempotencyKeys,
  workflowExecutions,
  workflowStepExecutions,
  eventOutbox,
  webhookEndpoints,
  staffInvites,
  auditLogs,
};
