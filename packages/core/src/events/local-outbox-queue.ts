import type {
  DeadLetterJobDTO,
  OutboxQueueAdapter,
  OutboxWebhookJobData,
  QueueStatsDTO,
} from "@zay/types";
import { getDiagnosticMessage } from "#kernel/diagnostics";

export const LOCAL_WEBHOOK_QUEUE_NAME = "zay-webhooks";
const DEFAULT_MAX_FAILED_JOBS = 1_000;

/**
 * Lightweight single-node in-process queue adapter for Event Outbox webhook delivery.
 * Zero external dependencies — swap for `@zay/queue-bullmq` when scaling horizontally.
 */
export class LocalOutboxQueue implements OutboxQueueAdapter {
  private readonly queueName: string;
  private readonly maxFailedJobs: number;
  private processor: ((job: OutboxWebhookJobData, attempt: number) => Promise<void>) | null = null;
  private readonly pending: OutboxWebhookJobData[] = [];
  private readonly failedJobs = new Map<string, DeadLetterJobDTO>();
  private active = 0;
  private completed = 0;
  private closed = false;

  constructor(options: { queueName?: string; maxFailedJobs?: number } = {}) {
    this.queueName = options.queueName ?? LOCAL_WEBHOOK_QUEUE_NAME;
    const requestedMax = options.maxFailedJobs ?? DEFAULT_MAX_FAILED_JOBS;
    this.maxFailedJobs =
      Number.isFinite(requestedMax) && requestedMax >= 1
        ? Math.floor(requestedMax)
        : DEFAULT_MAX_FAILED_JOBS;
  }

  private readonly inFlight = new Set<Promise<void>>();
  private readonly maxPendingJobs = 10_000;

  async enqueue(job: OutboxWebhookJobData, attempt = 1): Promise<void> {
    if (this.closed) {
      return;
    }

    if (!this.processor) {
      if (this.pending.length >= this.maxPendingJobs) {
        this.pending.shift();
      }

      this.pending.push(job);
      return;
    }

    queueMicrotask(() => {
      this.scheduleJob(job, attempt);
    });
  }

  private scheduleJob(job: OutboxWebhookJobData, attempt: number): void {
    const task = this.runJob(job, attempt).finally(() => {
      this.inFlight.delete(task);
    });
    this.inFlight.add(task);
  }

  startWorker(processor: (job: OutboxWebhookJobData, attempt: number) => Promise<void>): void {
    this.processor = processor;
    this.closed = false;

    while (this.pending.length > 0) {
      const next = this.pending.shift()!;
      queueMicrotask(() => {
        this.scheduleJob(next, 1);
      });
    }
  }

  private async runJob(job: OutboxWebhookJobData, attempt: number): Promise<void> {
    if (this.closed || !this.processor) {
      return;
    }

    this.active += 1;

    try {
      await this.processor(job, attempt);
      this.completed += 1;
      this.failedJobs.delete(job.eventId);
    } catch (err) {
      if (!this.failedJobs.has(job.eventId) && this.failedJobs.size >= this.maxFailedJobs) {
        const oldestJobId = this.failedJobs.keys().next().value;

        if (oldestJobId !== undefined) {
          this.failedJobs.delete(oldestJobId);
        }
      }

      const failedReason = getDiagnosticMessage(err);
      const now = Date.now();
      this.failedJobs.set(job.eventId, {
        jobId: job.eventId,
        name: job.eventName,
        data: job,
        attemptsMade: attempt,
        maxAttempts: 1,
        failedReason,
        timestamp: now,
        finishedOn: now,
      });
    } finally {
      this.active = Math.max(0, this.active - 1);
    }
  }

  async getStats(): Promise<QueueStatsDTO> {
    return {
      mode: "local",
      queueName: this.queueName,
      waiting: this.pending.length,
      active: this.active,
      completed: this.completed,
      failed: this.failedJobs.size,
      delayed: 0,
    };
  }

  async listFailed(limit = 50): Promise<DeadLetterJobDTO[]> {
    const normalizedLimit = Number.isFinite(limit) ? Math.floor(limit) : 50;
    const safeLimit = Math.min(200, Math.max(1, normalizedLimit));

    return Array.from(this.failedJobs.values()).slice(0, safeLimit);
  }

  async retryFailed(jobId: string): Promise<boolean> {
    const entry = this.failedJobs.get(jobId);

    if (!entry) {
      return false;
    }

    this.failedJobs.delete(jobId);
    await this.enqueue(entry.data, entry.attemptsMade + 1);

    return true;
  }

  async removeFailed(jobId: string): Promise<boolean> {
    return this.failedJobs.delete(jobId);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.processor = null;
    this.pending.length = 0;

    if (this.inFlight.size > 0) {
      await Promise.allSettled(Array.from(this.inFlight));
    }
  }
}
