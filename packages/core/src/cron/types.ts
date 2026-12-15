import type { CronQueueAdapter } from "@zay/types";
import type { ZayLogger } from "#kernel/logger";

export interface CronSchedulerOptions {
  adapter?: CronQueueAdapter;
  /** Whether this replica should execute scheduled jobs (false in `WORKER_MODE=web`). */
  runWorker?: boolean;
  logger?: ZayLogger;
}
