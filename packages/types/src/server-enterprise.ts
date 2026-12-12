import { z } from "zod";
import type { CompensationOutcome } from "./workflow.js";

// ============================================================================
// Idempotency Keys
// ============================================================================

export type IdempotencyStatus = "in_progress" | "completed";

export interface IdempotencyRecordDTO {
  key: string;
  method: string;
  path: string;
  requestHash: string;
  status: IdempotencyStatus;
  responseStatus: number | null;
  responseBody: unknown;
  createdAt: string;
  expiresAt: string;
}

// ============================================================================
// Persistent Workflow Execution Ledger
// ============================================================================

export type WorkflowExecutionStatus =
  | "running"
  | "compensating"
  | "completed"
  | "compensated"
  | "failed";

export type WorkflowStepStatus =
  | "running"
  | "completed"
  | "failed"
  | "compensating"
  | "compensated"
  | "comp_failed";

export interface WorkflowStepExecutionDTO {
  id: string;
  executionId: string;
  stepName: string;
  stepIndex: number;
  status: WorkflowStepStatus;
  inputSnapshot: unknown;
  outputSnapshot: unknown;
  compensateInput: unknown;
  attempt: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface WorkflowExecutionDTO {
  id: string;
  workflowName: string;
  status: WorkflowExecutionStatus;
  activeStep?: string | null;
  lastHeartbeatAt?: string | null;
  executedSteps: string[];
  compensations: Array<{
    stepName: string;
    status: CompensationOutcome["status"];
    error?: string;
  }>;
  steps?: WorkflowStepExecutionDTO[];
  errorMessage: string | null;
  durationMs: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  finishedAt: string | null;
}

// ============================================================================
// Order Activity Timeline & Fulfillment Lifecycle
// ============================================================================

export type OrderEventType =
  | "order.placed"
  | "order.payment_failed"
  | "payment.captured"
  | "payment.refunded"
  | "fulfillment.created"
  | "fulfillment.shipped"
  | "fulfillment.delivered"
  | "fulfillment.canceled"
  | "order.canceled"
  | "order.return_requested"
  | "order.exchange_created"
  | "order.exchange_canceled"
  | "order.claim_created"
  | "order.claim_resolved"
  | "order.note";

export interface OrderEventDTO {
  id: string;
  orderId: string;
  type: OrderEventType;
  actor: string | null;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export const createOrderNoteSchema = z.object({
  message: z.string().trim().min(1, "Note message is required").max(2000),
});

export const shipFulfillmentSchema = z.object({
  trackingNumber: z.string().trim().min(1).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const createPaymentSessionSchema = z.object({
  providerId: z.string().trim().min(1).default("manual"),
});

export type CreateOrderNoteInput = z.input<typeof createOrderNoteSchema>;
export type ShipFulfillmentInput = z.input<typeof shipFulfillmentSchema>;
export type CreatePaymentSessionInput = z.input<typeof createPaymentSessionSchema>;

// ============================================================================
// Durable Event Outbox & Outbound Webhooks
// ============================================================================

export type OutboxStatus = "pending" | "delivered" | "failed";

export interface OutboxEventDTO {
  id: string;
  eventName: string;
  payload: unknown;
  status: OutboxStatus;
  attempts: number;
  lastError: string | null;
  nextRetryAt: string;
  createdAt: string;
  deliveredAt: string | null;
}

export interface WebhookEndpointDTO {
  id: string;
  url: string;
  events: string[];
  secret: string;
  redactedSecret: string;
  isActive: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export const createWebhookSchema = z.object({
  url: z
    .string()
    .url("Webhook URL must be a valid HTTP(S) URL")
    .refine((value) => /^https?:\/\//i.test(value), "Webhook URL must use http:// or https://"),
  events: z.array(z.string().min(1)).min(1, "Subscribe to at least one event"),
  description: z.string().trim().nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

export const updateWebhookSchema = createWebhookSchema.partial();

export type CreateWebhookInput = z.input<typeof createWebhookSchema>;
export type UpdateWebhookInput = z.input<typeof updateWebhookSchema>;
