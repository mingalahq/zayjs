import { createHmac, timingSafeEqual } from "node:crypto";
import type { OutboxRepository, WebhookRepository } from "@zay/db/internal";
import type {
  OutboxEventDTO,
  OutboxQueueAdapter,
  OutboxWebhookJobData,
  ZayEventMap,
} from "@zay/types";
import { ZayHttpError } from "#http/utils";
import { InMemoryEventBus } from "./event-bus.js";
import { LocalOutboxQueue } from "./local-outbox-queue.js";
import type {
  DurableEventBusOptions,
  VerifyWebhookSignatureOptions,
  WebhookFetchFn,
} from "./types.js";
import { assertSafeWebhookUrl, pinnedWebhookPost } from "./webhook-url-guard.js";

export const DEFAULT_CRITICAL_EVENT_PREFIXES = [
  "order.",
  "payment.",
  "refund.",
  "fulfillment.",
  "inventory.",
] as const;

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  const digest = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

export function verifyWebhookSignature(
  secret: string,
  signatureHeader: string,
  rawBody: string,
  options?: VerifyWebhookSignatureOptions,
): boolean {
  let timestamp: string | undefined;
  const signatures: string[] = [];

  for (const rawPair of signatureHeader.split(",")) {
    const trimmed = rawPair.trim();
    const eqIndex = trimmed.indexOf("=");

    if (eqIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();

    if (key === "t" && timestamp === undefined) {
      timestamp = val;
    } else if (key === "v1" && val.length > 0) {
      signatures.push(val);
    }
  }

  if (!timestamp || signatures.length === 0 || !/^\d+$/.test(timestamp)) {
    return false;
  }

  const toleranceSeconds =
    options?.toleranceSeconds === undefined
      ? DEFAULT_WEBHOOK_TOLERANCE_SECONDS
      : options.toleranceSeconds;

  if (toleranceSeconds !== null) {
    const parsedTs = Number(timestamp);
    const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);

    if (Math.abs(nowSec - parsedTs) > Math.max(0, toleranceSeconds)) {
      return false;
    }
  }

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");

  for (const provided of signatures) {
    const providedBuf = Buffer.from(provided, "utf8");

    if (providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf)) {
      return true;
    }
  }

  return false;
}

const MAX_TRACKED_DELIVERED_EVENTS = 5_000;
const OUTBOX_INITIAL_LEASE_MS = 30_000;

/**
 * Durable Event Bus extending InMemoryEventBus:
 * - Delivers synchronously to in-process subscribers for zero regression.
 * - Persists domain events into `event_outbox` for at-least-once delivery.
 * - Signs outbound webhooks with HMAC-SHA256 (`X-Zay-Signature`) and retries with exponential backoff.
 */
export class DurableEventBus extends InMemoryEventBus {
  private readonly outboxRepo: OutboxRepository;
  private readonly webhookRepo: WebhookRepository;
  private readonly fetcher: WebhookFetchFn;
  private readonly hasCustomFetcher: boolean;
  private readonly deliveryTimeoutMs: number;
  private queueAdapter: OutboxQueueAdapter;
  private readonly runWorker: boolean;
  private readonly strictOutbox: boolean | undefined;
  private readonly strictEventPrefixes: readonly string[];
  private readonly onOutboxError?: (eventName: string, error: unknown) => void;
  private readonly onSubscriberError?: (eventName: string, error: unknown) => void;
  private readonly deliveredEndpoints = new Map<string, Set<string>>();
  private flushing = false;

  constructor(options: DurableEventBusOptions) {
    super();
    this.outboxRepo = options.outboxRepo;
    this.webhookRepo = options.webhookRepo;
    this.hasCustomFetcher = options.fetcher !== undefined;
    this.fetcher =
      options.fetcher ??
      (async (url, init) => {
        const response = await fetch(url, { ...init, redirect: "error" });
        return { ok: response.ok, status: response.status };
      });
    this.deliveryTimeoutMs = options.deliveryTimeoutMs ?? 10_000;
    this.queueAdapter = options.queueAdapter ?? new LocalOutboxQueue();
    this.runWorker = options.runWorker ?? true;
    this.strictOutbox = options.strictOutbox;
    this.strictEventPrefixes = options.strictEventPrefixes ?? DEFAULT_CRITICAL_EVENT_PREFIXES;
    this.onOutboxError = options.onOutboxError;
    this.onSubscriberError = options.onSubscriberError;
  }

  private isStrictEvent(eventName: string): boolean {
    if (this.strictOutbox === true) {
      return true;
    }

    if (this.strictOutbox === false) {
      return false;
    }

    return this.strictEventPrefixes.some((prefix) => eventName.startsWith(prefix));
  }

  get queue(): OutboxQueueAdapter {
    return this.queueAdapter;
  }

  private get hasExternalQueueAdapter(): boolean {
    return !(this.queueAdapter instanceof LocalOutboxQueue);
  }

  setQueueAdapter(adapter: OutboxQueueAdapter): void {
    this.queueAdapter = adapter;
  }

  /**
   * Persists an outbox event inside the caller's PostgreSQL transaction so business
   * mutations and durable outbox records commit or roll back atomically.
   */
  async enqueueTransactional<K extends keyof ZayEventMap>(
    tx: unknown,
    event: K,
    payload: ZayEventMap[K],
  ): Promise<OutboxEventDTO> {
    return await this.outboxRepo.enqueue(String(event), payload, tx);
  }

  /**
   * Dispatches in-process subscribers and pushes an already-committed outbox record
   * onto the queue adapter after a transaction commits.
   */
  async notifyAfterCommit<K extends keyof ZayEventMap>(
    event: K,
    payload: ZayEventMap[K],
    record: OutboxEventDTO,
  ): Promise<void> {
    await super.emit(event, payload);

    try {
      if (this.hasExternalQueueAdapter && this.outboxRepo.claimById) {
        const claimed = await this.outboxRepo.claimById(record.id, OUTBOX_INITIAL_LEASE_MS);

        if (!claimed) {
          return;
        }
      }

      await this.queueAdapter.enqueue({
        eventId: record.id,
        eventName: record.eventName,
        payload: record.payload,
        createdAt: record.createdAt,
      });
    } catch (error) {
      // The outbox row is already durably committed in PostgreSQL; sweeper will retry.
      this.onOutboxError?.(record.eventName, error);
      this.logger.error("[Outbox] Failed to push committed event to queue adapter", {
        eventId: record.id,
        eventName: record.eventName,
        error,
      });
    }
  }

  override async emit<K extends keyof ZayEventMap>(
    event: K,
    payload: ZayEventMap[K],
  ): Promise<void> {
    const eventName = String(event);
    let record: OutboxEventDTO | undefined;

    if (eventName !== "kernel.booted") {
      try {
        const initialLease = this.hasExternalQueueAdapter
          ? new Date(Date.now() + OUTBOX_INITIAL_LEASE_MS)
          : undefined;
        record = await this.outboxRepo.enqueue(eventName, payload, undefined, initialLease);
      } catch (error) {
        this.onOutboxError?.(eventName, error);
        this.logger.error("[Outbox] Failed to persist outbox event", {
          eventName,
          error,
        });

        if (this.isStrictEvent(eventName)) {
          throw error;
        }
      }
    }

    try {
      await super.emit(event, payload);
    } catch (err) {
      this.onSubscriberError?.(eventName, err);
      throw err;
    }

    if (record) {
      try {
        await this.queueAdapter.enqueue({
          eventId: record.id,
          eventName: record.eventName,
          payload: record.payload,
          createdAt: record.createdAt,
        });
      } catch (error) {
        this.onOutboxError?.(eventName, error);
        this.logger.error("[Outbox] Failed to dispatch outbox event to queue", {
          eventId: record.id,
          eventName,
          error,
        });
      }
    }
  }

  private async deliverToEndpoint(
    hook: { id: string; url: string; secret: string },
    item: OutboxWebhookJobData,
    timestamp: string,
    rawBody: string,
  ): Promise<string | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.deliveryTimeoutMs);

    try {
      const signature = signWebhookPayload(hook.secret, timestamp, rawBody);
      const deliveryHeaders = {
        "Content-Type": "application/json",
        "Idempotency-Key": `${item.eventId}:${hook.id}`,
        "X-Zay-Event": item.eventName,
        "X-Zay-Delivery-Id": item.eventId,
        "X-Zay-Signature": signature,
      };

      let response: { ok: boolean; status: number };

      if (this.hasCustomFetcher) {
        assertSafeWebhookUrl(hook.url);
        response = await this.fetcher(hook.url, {
          method: "POST",
          headers: deliveryHeaders,
          body: rawBody,
          signal: controller.signal,
          redirect: "error",
        });
      } else {
        response = await pinnedWebhookPost(hook.url, {
          headers: deliveryHeaders,
          body: rawBody,
          signal: controller.signal,
        });
      }

      if (!response.ok) {
        return `Webhook ${hook.id} returned HTTP ${response.status}`;
      }

      return null;
    } catch (err) {
      if (err instanceof ZayHttpError) {
        return `Webhook ${hook.id}: ${err.message}`;
      }

      if (err instanceof Error && err.name === "AbortError") {
        return `Webhook ${hook.id}: delivery timed out`;
      }

      return `Webhook ${hook.id}: delivery failed`;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Delivers a single outbox event to all matching active webhook endpoints.
   * Shared by both the in-process poller and the BullMQ distributed worker.
   */
  async deliverOutboxItem(
    item: OutboxWebhookJobData,
    attemptNumber: number,
  ): Promise<{ delivered: boolean; errors: string[] }> {
    const endpoints = await this.webhookRepo.listActiveForEvent(item.eventName);

    if (endpoints.length === 0) {
      await this.outboxRepo.markDelivered(item.eventId);
      return { delivered: true, errors: [] };
    }

    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = JSON.stringify({
      id: item.eventId,
      event: item.eventName,
      createdAt: item.createdAt,
      data: item.payload,
    });

    const alreadyDelivered = this.deliveredEndpoints.get(item.eventId) ?? new Set<string>();
    const errors: string[] = [];

    for (const hook of endpoints) {
      if (alreadyDelivered.has(hook.id)) {
        continue;
      }

      const deliveryError = await this.deliverToEndpoint(hook, item, timestamp, rawBody);

      if (deliveryError) {
        errors.push(deliveryError);
      } else {
        alreadyDelivered.add(hook.id);
      }
    }

    if (errors.length === 0) {
      this.deliveredEndpoints.delete(item.eventId);
      await this.outboxRepo.markDelivered(item.eventId);

      return { delivered: true, errors: [] };
    }

    if (
      !this.deliveredEndpoints.has(item.eventId) &&
      this.deliveredEndpoints.size >= MAX_TRACKED_DELIVERED_EVENTS
    ) {
      const oldestEventId = this.deliveredEndpoints.keys().next().value;

      if (oldestEventId !== undefined) {
        this.deliveredEndpoints.delete(oldestEventId);
      }
    }

    this.deliveredEndpoints.set(item.eventId, alreadyDelivered);
    await this.outboxRepo.markRetryOrFailed(item.eventId, attemptNumber, errors.join("; "));

    return { delivered: false, errors };
  }

  async flush(limit = 25): Promise<{ processed: number; delivered: number; failed: number }> {
    if (this.flushing) {
      return { processed: 0, delivered: 0, failed: 0 };
    }

    this.flushing = true;
    let processed = 0;
    let delivered = 0;
    let failed = 0;

    try {
      const due = await this.outboxRepo.claimDue(limit);

      for (const item of due) {
        processed += 1;
        const result = await this.deliverOutboxItem(
          {
            eventId: item.id,
            eventName: item.eventName,
            payload: item.payload,
            createdAt: item.createdAt,
          },
          item.attempts + 1,
        );

        if (result.delivered) {
          delivered += 1;
        } else {
          failed += 1;
        }
      }
    } finally {
      this.flushing = false;
    }

    return { processed, delivered, failed };
  }

  startWorker(): void {
    if (!this.runWorker) {
      return;
    }

    this.queueAdapter.startWorker(async (jobData, attempt) => {
      const result = await this.deliverOutboxItem(jobData, attempt);

      if (!result.delivered) {
        throw new Error(result.errors.join("; ") || "Webhook delivery failed");
      }
    });
  }

  async stopWorker(): Promise<void> {
    await this.queueAdapter.close();
  }
}
