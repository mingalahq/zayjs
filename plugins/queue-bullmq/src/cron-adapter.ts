import type { CronQueueAdapter, QueueStatsDTO } from "@zay/types";
import { type ConnectionOptions, type Job, Queue, Worker } from "bullmq";
import { parseRedisConnectionOptions } from "./connection.js";
import { defaultQueueLogger, type QueueLogger } from "./logger.js";

export const CRON_QUEUE_NAME = "zay-cron";

export interface BullMQCronAdapterOptions {
  redisUrl: string;
  queueName?: string;
  prefix?: string;
  concurrency?: number;
  logger?: QueueLogger;
}

export class BullMQCronAdapter implements CronQueueAdapter {
  private readonly queueName: string;
  private readonly prefix: string;
  private readonly concurrency: number;
  private readonly logger: QueueLogger;
  private readonly connection: ConnectionOptions;
  private readonly queue: Queue<{ jobName: string }>;
  private worker: Worker<{ jobName: string }> | null = null;

  constructor(options: BullMQCronAdapterOptions) {
    this.queueName = options.queueName ?? CRON_QUEUE_NAME;
    this.prefix = options.prefix ?? "zay";
    this.concurrency = options.concurrency ?? 5;
    this.logger = options.logger ?? defaultQueueLogger;
    this.connection = parseRedisConnectionOptions(options.redisUrl);
    this.queue = new Queue<{ jobName: string }>(this.queueName, {
      connection: this.connection,
      prefix: this.prefix,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 200 },
      },
    });
    this.queue.on("error", (error) => {
      this.logger.error("[Cron] Failed to process BullMQ cron queue", {
        queueName: this.queueName,
        error,
      });
    });
  }

  async upsertScheduler(jobName: string, pattern: string): Promise<void> {
    await this.queue.upsertJobScheduler(
      `cron:${jobName}`,
      { pattern },
      {
        name: jobName,
        data: { jobName },
      },
    );
  }

  async removeScheduler(jobName: string): Promise<void> {
    await this.queue.removeJobScheduler(`cron:${jobName}`);
  }

  async enqueueNow(jobName: string): Promise<void> {
    await this.queue.add(jobName, { jobName });
  }

  startWorker(processor: (jobName: string) => Promise<void>): void {
    if (this.worker) {
      return;
    }

    this.worker = new Worker<{ jobName: string }>(
      this.queueName,
      async (job: Job<{ jobName: string }>) => {
        await processor(job.data.jobName ?? job.name);
      },
      {
        connection: this.connection,
        prefix: this.prefix,
        concurrency: this.concurrency,
      },
    );

    this.worker.on("error", (error) => {
      this.logger.error("[Cron] Failed to run BullMQ cron worker", {
        queueName: this.queueName,
        error,
      });
    });

    this.worker.on("failed", (job, error) => {
      this.logger.error("[Cron] Failed to execute scheduled job", {
        queueName: this.queueName,
        jobName: job?.name ?? "unknown",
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
