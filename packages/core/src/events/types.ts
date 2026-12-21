import type { OutboxRepository, WebhookRepository } from "@zay/db/internal";
import type { OutboxQueueAdapter } from "@zay/types";

export type WebhookFetchFn = (
  url: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
    redirect?: "error" | "follow" | "manual";
  },
) => Promise<{ ok: boolean; status: number }>;

export interface DurableEventBusOptions {
  outboxRepo: OutboxRepository;
  webhookRepo: WebhookRepository;
  fetcher?: WebhookFetchFn;
  deliveryTimeoutMs?: number;
  /** Optional queue adapter (defaults to `LocalOutboxQueue`). */
  queueAdapter?: OutboxQueueAdapter;
  /** Whether this replica should run background workers (false in `WORKER_MODE=web`). */
  runWorker?: boolean;
  /**
   * Controls outbox persistence failure handling:
   * - `true`: ALL outbox persistence failures throw.
   * - `false`: No outbox persistence failures throw (log + callback only).
   * - `undefined` (default): Critical commerce events (`strictEventPrefixes`) throw; non-critical events log.
   */
  strictOutbox?: boolean;
  /** Event name prefixes treated as critical when `strictOutbox` is undefined. */
  strictEventPrefixes?: readonly string[];
  /** Optional callback invoked when outbox persistence or queue dispatch fails. */
  onOutboxError?: (eventName: string, error: unknown) => void;
  /** Optional callback invoked when an in-process event subscriber throws. */
  onSubscriberError?: (eventName: string, error: unknown) => void;
}

export interface VerifyWebhookSignatureOptions {
  /**
   * Reject signatures whose `t=` Unix timestamp differs from now by more than this many seconds.
   * Defaults to `300` (5 minutes). Pass `null` explicitly to disable replay timestamp validation.
   */
  toleranceSeconds?: number | null;
  /** Current wall-clock timestamp in milliseconds (primarily for deterministic testing). */
  nowMs?: number;
}
