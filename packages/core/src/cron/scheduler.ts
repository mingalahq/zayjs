import type { CronJobInfo, CronQueueAdapter, CronSchedulerLike, QueueStatsDTO } from "@zay/types";
import { getDiagnosticMessage } from "#kernel/diagnostics";
import { type ZayLogger, zayLogger } from "#kernel/logger";
import type { CronSchedulerOptions } from "./types.js";

export const LOCAL_CRON_QUEUE_NAME = "zay-cron";

interface RegisteredCronJob {
  name: string;
  expression: string;
  pattern: string;
  handler: () => Promise<void> | void;
  lastRunAt?: string;
}

/**
 * Normalizes shorthand cron presets (`@hourly`, `@daily`, etc.) into standard
 * 5-field cron patterns.
 */
export function normalizeCronPattern(expression: string): string {
  const trimmed = expression.trim();

  switch (trimmed.toLowerCase()) {
    case "@yearly":
    case "@annually":
      return "0 0 1 1 *";
    case "@monthly":
      return "0 0 1 * *";
    case "@weekly":
      return "0 0 * * 0";
    case "@daily":
    case "@midnight":
      return "0 0 * * *";
    case "@hourly":
      return "0 * * * *";
    default:
      return trimmed;
  }
}

function estimateIntervalMs(pattern: string): number {
  const parts = pattern.trim().split(/\s+/);

  if (parts.length !== 5) {
    return 60_000;
  }

  const [minute, hour] = parts;

  if (minute === "*" && hour === "*") {
    return 60_000;
  }

  if (minute?.startsWith("*/")) {
    const mins = Number(minute.slice(2));

    if (Number.isFinite(mins) && mins > 0) {
      return mins * 60_000;
    }
  }

  if (hour === "*") {
    return 3_600_000;
  }

  return 86_400_000;
}

/**
 * Lightweight single-node in-process cron adapter.
 * Zero external dependencies — swap for `@zay/queue-bullmq` in multi-replica deployments.
 */
export class LocalCronAdapter implements CronQueueAdapter {
  private readonly queueName: string;
  private readonly patterns = new Map<string, string>();
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();
  private processor: ((jobName: string) => Promise<void>) | null = null;
  private completed = 0;
  private failed = 0;

  constructor(options: { queueName?: string } = {}) {
    this.queueName = options.queueName ?? LOCAL_CRON_QUEUE_NAME;
  }

  async upsertScheduler(jobName: string, pattern: string): Promise<void> {
    this.patterns.set(jobName, pattern);

    if (this.processor) {
      this.scheduleTimer(jobName, pattern);
    }
  }

  async removeScheduler(jobName: string): Promise<void> {
    this.patterns.delete(jobName);
    const existing = this.timers.get(jobName);

    if (existing) {
      clearInterval(existing);
      this.timers.delete(jobName);
    }
  }

  async enqueueNow(jobName: string): Promise<void> {
    if (!this.processor) {
      return;
    }

    await this.runTick(jobName);
  }

  startWorker(processor: (jobName: string) => Promise<void>): void {
    this.processor = processor;

    for (const [name, pattern] of this.patterns.entries()) {
      this.scheduleTimer(name, pattern);
    }
  }

  private scheduleTimer(jobName: string, pattern: string): void {
    const existing = this.timers.get(jobName);

    if (existing) {
      clearInterval(existing);
    }

    const intervalMs = estimateIntervalMs(pattern);
    const timer = setInterval(() => {
      void this.runTick(jobName);
    }, intervalMs);
    timer.unref?.();
    this.timers.set(jobName, timer);
  }

  private readonly runningJobs = new Set<string>();
  private readonly jobTimeoutMs = 60_000;

  private async runTick(jobName: string): Promise<void> {
    if (!this.processor || this.runningJobs.has(jobName)) {
      return;
    }

    this.runningJobs.add(jobName);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const jobPromise = Promise.resolve().then(() => this.processor?.(jobName));

    // Keep jobName locked in runningJobs until the underlying handler settles even after timeout
    void jobPromise.finally(() => {
      this.runningJobs.delete(jobName);
    });

    try {
      await Promise.race([
        jobPromise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Scheduled job "${jobName}" timed out after ${this.jobTimeoutMs}ms`));
          }, this.jobTimeoutMs);
          timer.unref?.();
        }),
      ]);
      this.completed += 1;
    } catch (err) {
      this.failed += 1;
      const errorMessage = getDiagnosticMessage(err);
      zayLogger.error(`[zay:cron] Scheduled job "${jobName}" failed:`, errorMessage);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async getStats(): Promise<QueueStatsDTO> {
    return {
      mode: "local",
      queueName: this.queueName,
      waiting: 0,
      active: this.runningJobs.size,
      completed: this.completed,
      failed: this.failed,
      delayed: this.timers.size,
    };
  }

  async close(): Promise<void> {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }

    this.timers.clear();
    this.processor = null;
  }
}

/**
 * Pluggable CronScheduler. Defaults to `LocalCronAdapter` for single-node setups
 * and seamlessly swaps to distributed adapters (e.g. `@zay/queue-bullmq`) via plugins.
 */
export class CronScheduler implements CronSchedulerLike {
  private readonly jobs = new Map<string, RegisteredCronJob>();
  private adapter: CronQueueAdapter;
  private readonly runWorker: boolean;
  private readonly logger: ZayLogger;
  private started = false;

  constructor(options: CronSchedulerOptions = {}) {
    this.adapter = options.adapter ?? new LocalCronAdapter();
    this.runWorker = options.runWorker ?? true;
    this.logger = options.logger ?? zayLogger;
  }

  setAdapter(adapter: CronQueueAdapter): void {
    this.adapter = adapter;
  }

  schedule(name: string, expression: string, handler: () => Promise<void> | void): void {
    const pattern = normalizeCronPattern(expression);
    const job: RegisteredCronJob = { name, expression, pattern, handler };
    this.jobs.set(name, job);

    if (this.started) {
      void this.adapter.upsertScheduler(name, pattern).catch((err) => {
        this.logger.error(`[zay:cron] Failed to register scheduler "${name}":`, err);
      });
    }
  }

  unschedule(name: string): boolean {
    const deleted = this.jobs.delete(name);

    if (deleted && this.adapter.removeScheduler) {
      const removeScheduler = this.adapter.removeScheduler.bind(this.adapter);
      void (async () => {
        try {
          await removeScheduler(name);
        } catch (err) {
          const errorMessage = getDiagnosticMessage(err);
          this.logger.error(
            `[zay:cron] Failed to remove scheduler "${name}" from adapter:`,
            errorMessage,
          );
        }
      })();
    }

    return deleted;
  }

  async unscheduleAsync(name: string): Promise<boolean> {
    const deleted = this.jobs.delete(name);

    if (deleted && this.adapter.removeScheduler) {
      await this.adapter.removeScheduler(name);
    }

    return deleted;
  }

  async trigger(name: string): Promise<void> {
    const job = this.jobs.get(name);

    if (!job) {
      throw new Error(`Cron job "${name}" is not registered`);
    }

    job.lastRunAt = new Date().toISOString();
    await job.handler();
  }

  list(): CronJobInfo[] {
    return Array.from(this.jobs.values()).map((j) => ({
      name: j.name,
      expression: j.expression,
      running: this.started,
      lastRunAt: j.lastRunAt,
    }));
  }

  getStats(): Promise<QueueStatsDTO> {
    return this.adapter.getStats();
  }

  async start(): Promise<void> {
    if (this.started) {
      return;
    }

    this.started = true;

    try {
      for (const job of this.jobs.values()) {
        await this.adapter.upsertScheduler(job.name, job.pattern);
      }

      if (this.runWorker) {
        this.adapter.startWorker(async (jobName) => {
          await this.trigger(jobName);
        });
      }
    } catch (err) {
      this.started = false;
      await this.adapter.close().catch(() => {});
      throw err;
    }
  }

  async stopAll(): Promise<void> {
    this.started = false;
    await this.adapter.close();
  }
}
