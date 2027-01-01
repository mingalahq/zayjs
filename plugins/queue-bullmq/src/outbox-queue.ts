import type {
  DeadLetterJobDTO,
  OutboxQueueAdapter,
  OutboxWebhookJobData,
  QueueStatsDTO,
} from "@zay/types";
import { type ConnectionOptions, type Job, Queue, Worker } from "bullmq";
import { parseRedisConnectionOptions } from "./connection.js";
import { defaultQueueLogger, type QueueLogger } from "./logger.js";

export interface BullMQOutboxQueueOptions {
  redisUrl: string;
  queueName?: string;
  prefix?: string;
  attempts?: number;
  backoffDelayMs?: number;
  concurrency?: number;
  logger?: QueueLogger;
}

export const WEBHOOK_QUEUE_NAME = "zay-webhooks";

/** Failed webhook jobs stay inspectable and replayable in the DLQ for 30 days. */
const FAILED_JOB_RETENTION_SECONDS = 30 * 24 * 60 * 60;

/**
 * BullMQ-backed distributed queue & worker for Event Outbox webhook delivery.
 * Provides automatic exponential backoff, deduplication via `jobId: eventId`,
 * and Dead-Letter Queue (DLQ) inspection & replay.
 */
export class BullMQOutboxQueue implements OutboxQueueAdapter {
  private readonly queueName: string;
  private readonly prefix: string;
  private readonly connection: ConnectionOptions;
  private readonly attempts: number;
  private readonly backoffDelayMs: number;
  private readonly concurrency: number;
  private readonly logger: QueueLogger;
  private readonly queue: Queue<OutboxWebhookJobData>;
  private worker: Worker<OutboxWebhookJobData> | null = null;

  constructor(options: BullMQOutboxQueueOptions) {
    this.queueName = options.queueName ?? WEBHOOK_QUEUE_NAME;
    this.prefix = options.prefix ?? "zay";
    this.connection = parseRedisConnectionOptions(options.redisUrl);
    this.attempts = options.attempts ?? 5;
    this.backoffDelayMs = options.backoffDelayMs ?? 2_000;
    this.concurrency = options.concurrency ?? 10;
    this.logger = options.logger ?? defaultQueueLogger;

    this.queue = new Queue<OutboxWebhookJobData>(this.queueName, {
      connection: this.connection,
      prefix: this.prefix,
      defaultJobOptions: {
        attempts: this.attempts,
        backoff: {
          type: "exponential",
          delay: this.backoffDelayMs,
        },
        removeOnComplete: { count: 1_000 },
        removeOnFail: { age: FAILED_JOB_RETENTION_SECONDS },
      },
    });
    this.queue.on("error", (error) => {
      this.logger.error("[Outbox] Failed to process BullMQ webhook queue", {
        queueName: this.queueName,
        error,
      });
    });
  }

  async enqueue(job: OutboxWebhookJobData): Promise<void> {
    await this.queue.add(job.eventName, job, {
      jobId: job.eventId,
    });
  }

  startWorker(processor: (job: OutboxWebhookJobData, attempt: number) => Promise<void>): void {
    if (this.worker) {
      return;
    }

    this.worker = new Worker<OutboxWebhookJobData>(
      this.queueName,
      async (job: Job<OutboxWebhookJobData>) => {
        await processor(job.data, job.attemptsMade + 1);
      },
      {
        connection: this.connection,
        prefix: this.prefix,
        concurrency: this.concurrency,
      },
    );

    this.worker.on("error", (error) => {
      this.logger.error("[Outbox] Failed to run BullMQ webhook worker", {
        queueName: this.queueName,
        error,
      });
    });

    this.worker.on("failed", (job, error) => {
      this.logger.error("[Outbox] Failed to deliver webhook job", {
        queueName: this.queueName,
        jobId: job?.id ?? "unknown",
        attempt: job?.attemptsMade ?? 0,
        error,
      });
    });
  }

  async getStats(): Promise<QueueStatsDTO> {
    const counts = await this.queue.getJobCounts(
      "waiting",
      "active",
      "completed",
      "failed",
      "delayed",
    );

    return {
      mode: "bullmq",
      queueName: this.queueName,
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      completed: counts.completed ?? 0,
      failed: counts.failed ?? 0,
      delayed: counts.delayed ?? 0,
    };
  }

  async listFailed(limit = 50): Promise<DeadLetterJobDTO[]> {
    const normalizedLimit = Number.isFinite(limit) ? Math.floor(limit) : 50;
    const safeLimit = Math.min(200, Math.max(1, normalizedLimit));
    const jobs = await this.queue.getFailed(0, safeLimit - 1);

    return jobs.map((job) => ({
      jobId: String(job.id ?? ""),
      name: job.name,
      data: job.data,
      attemptsMade: job.attemptsMade,
      maxAttempts: job.opts.attempts ?? this.attempts,
      failedReason: job.failedReason ?? "Unknown error",
      timestamp: job.timestamp,
      finishedOn: job.finishedOn ?? null,
    }));
  }

  async retryFailed(jobId: string): Promise<boolean> {
    const job = await this.queue.getJob(jobId);

    if (!job || !(await job.isFailed())) {
      return false;
    }

    await job.retry();

    return true;
  }

  async removeFailed(jobId: string): Promise<boolean> {
    const job = await this.queue.getJob(jobId);

    if (!job || !(await job.isFailed())) {
      return false;
    }

    await job.remove();

    return true;
  }

  async close(): Promise<void> {
    const activeWorker = this.worker;
    this.worker = null;

    try {
      if (activeWorker) {
        await activeWorker.close();
      }
    } finally {
      await this.queue.close();
    }
  }
}
