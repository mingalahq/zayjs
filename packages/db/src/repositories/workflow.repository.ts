import type {
  WorkflowExecutionDTO,
  WorkflowExecutionStatus,
  WorkflowStepExecutionDTO,
  WorkflowStepStatus,
} from "@zay/types";
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { escapeLikePattern } from "../query-utils.js";
import { workflowExecutions, workflowStepExecutions } from "../schemas/platform.js";

export interface WorkflowExecutionListParams {
  limit?: number;
  offset?: number;
  q?: string;
  status?: string;
  createdAfter?: Date;
  createdBefore?: Date;
  sort?: string;
  direction?: "asc" | "desc";
}

export interface RecordWorkflowStartInput {
  id: string;
  workflowName: string;
  metadata?: Record<string, unknown>;
}

export interface RecordWorkflowFinishInput {
  status: WorkflowExecutionStatus;
  executedSteps: string[];
  compensations: Array<{
    stepName: string;
    status: "compensated" | "failed";
    error?: string;
  }>;
  errorMessage?: string | null;
  durationMs: number;
}

export interface RecordStepStartInput {
  id: string;
  executionId: string;
  stepName: string;
  stepIndex: number;
  inputSnapshot?: unknown;
  attempt: number;
}

export interface RecordStepCompleteInput {
  outputSnapshot?: unknown;
  compensateInput?: unknown;
}

export interface WorkflowExecutionRepository {
  recordStart(input: RecordWorkflowStartInput): Promise<void>;
  recordFinish(id: string, input: RecordWorkflowFinishInput): Promise<void>;
  markExecutionStatus(
    id: string,
    status: WorkflowExecutionStatus,
    patch?: { activeStep?: string | null; heartbeatAt?: Date },
  ): Promise<void>;
  /**
   * Atomically transitions an execution to `"compensating"` only if it is eligible.
   * Returns `true` if this caller claimed ownership, `false` if already claimed or terminal.
   */
  claimForCompensation?(
    id: string,
    options?: { allowStaleCompensatingBefore?: Date },
  ): Promise<boolean>;
  recordStepStart(input: RecordStepStartInput): Promise<WorkflowStepExecutionDTO>;
  recordStepComplete(stepId: string, input: RecordStepCompleteInput): Promise<void>;
  recordStepFailed(stepId: string, errorMessage: string): Promise<void>;
  updateStepStatus(
    stepId: string,
    status: WorkflowStepStatus,
    errorMessage?: string | null,
  ): Promise<void>;
  listSteps(executionId: string): Promise<WorkflowStepExecutionDTO[]>;
  listRecoverableRuns(staleBefore: Date, limit?: number): Promise<WorkflowExecutionDTO[]>;
  list(limit?: number, offset?: number): Promise<WorkflowExecutionDTO[]>;
  listAll(): Promise<WorkflowExecutionDTO[]>;
  listPaginated?(
    params?: WorkflowExecutionListParams,
  ): Promise<{ executions: WorkflowExecutionDTO[]; count: number }>;
  count?(): Promise<number>;
  findById(id: string): Promise<WorkflowExecutionDTO | null>;
}

export class PostgresWorkflowExecutionRepository implements WorkflowExecutionRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toDTO(
    row: typeof workflowExecutions.$inferSelect,
    steps?: WorkflowStepExecutionDTO[],
  ): WorkflowExecutionDTO {
    return {
      id: row.id,
      workflowName: row.workflowName,
      status: row.status as WorkflowExecutionStatus,
      activeStep: row.activeStep ?? null,
      lastHeartbeatAt: row.lastHeartbeatAt ? row.lastHeartbeatAt.toISOString() : null,
      executedSteps: row.executedSteps ?? [],
      compensations: row.compensations ?? [],
      ...(steps ? { steps } : {}),
      errorMessage: row.errorMessage ?? null,
      durationMs: row.durationMs ?? null,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    };
  }

  private toStepDTO(row: typeof workflowStepExecutions.$inferSelect): WorkflowStepExecutionDTO {
    return {
      id: row.id,
      executionId: row.executionId,
      stepName: row.stepName,
      stepIndex: row.stepIndex,
      status: row.status as WorkflowStepStatus,
      inputSnapshot: row.inputSnapshot ?? null,
      outputSnapshot: row.outputSnapshot ?? null,
      compensateInput: row.compensateInput ?? null,
      attempt: row.attempt,
      errorMessage: row.errorMessage ?? null,
      startedAt: row.startedAt.toISOString(),
      finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    };
  }

  async recordStart(input: RecordWorkflowStartInput): Promise<void> {
    await this.db.insert(workflowExecutions).values({
      id: input.id,
      workflowName: input.workflowName,
      status: "running",
      lastHeartbeatAt: new Date(),
      metadata: input.metadata ?? null,
    });
  }

  async recordFinish(id: string, input: RecordWorkflowFinishInput): Promise<void> {
    const now = new Date();
    await this.db
      .update(workflowExecutions)
      .set({
        status: input.status,
        activeStep: null,
        lastHeartbeatAt: now,
        executedSteps: input.executedSteps,
        compensations: input.compensations,
        errorMessage: input.errorMessage ?? null,
        durationMs: input.durationMs,
        finishedAt: now,
      })
      .where(eq(workflowExecutions.id, id));
  }

  async markExecutionStatus(
    id: string,
    status: WorkflowExecutionStatus,
    patch?: { activeStep?: string | null; heartbeatAt?: Date },
  ): Promise<void> {
    await this.db
      .update(workflowExecutions)
      .set({
        status,
        ...(patch?.activeStep !== undefined ? { activeStep: patch.activeStep } : {}),
        lastHeartbeatAt: patch?.heartbeatAt ?? new Date(),
      })
      .where(eq(workflowExecutions.id, id));
  }

  async claimForCompensation(
    id: string,
    options?: { allowStaleCompensatingBefore?: Date },
  ): Promise<boolean> {
    const now = new Date();
    const staleCutoff = options?.allowStaleCompensatingBefore;
    const statusPredicate = staleCutoff
      ? or(
          eq(workflowExecutions.status, "failed"),
          and(
            inArray(workflowExecutions.status, ["running", "compensating"]),
            or(
              lte(workflowExecutions.lastHeartbeatAt, staleCutoff),
              sql`${workflowExecutions.lastHeartbeatAt} IS NULL`,
            ),
          ),
        )
      : inArray(workflowExecutions.status, ["running", "failed"]);

    const rows = await this.db
      .update(workflowExecutions)
      .set({
        status: "compensating",
        lastHeartbeatAt: now,
      })
      .where(and(eq(workflowExecutions.id, id), statusPredicate))
      .returning({ id: workflowExecutions.id });

    return rows.length > 0;
  }

  async recordStepStart(input: RecordStepStartInput): Promise<WorkflowStepExecutionDTO> {
    const now = new Date();
    const [row] = await this.db
      .insert(workflowStepExecutions)
      .values({
        id: input.id,
        executionId: input.executionId,
        stepName: input.stepName,
        stepIndex: input.stepIndex,
        status: "running",
        inputSnapshot: input.inputSnapshot ?? null,
        attempt: input.attempt,
        startedAt: now,
      })
      .onConflictDoUpdate({
        target: workflowStepExecutions.id,
        set: {
          status: "running",
          inputSnapshot: input.inputSnapshot ?? null,
          attempt: input.attempt,
          errorMessage: null,
          finishedAt: null,
        },
      })
      .returning();

    await this.db
      .update(workflowExecutions)
      .set({ activeStep: input.stepName, lastHeartbeatAt: now })
      .where(eq(workflowExecutions.id, input.executionId));

    return this.toStepDTO(row!);
  }

  async recordStepComplete(stepId: string, input: RecordStepCompleteInput): Promise<void> {
    const now = new Date();
    const [row] = await this.db
      .update(workflowStepExecutions)
      .set({
        status: "completed",
        outputSnapshot: input.outputSnapshot ?? null,
        compensateInput: input.compensateInput ?? null,
        finishedAt: now,
      })
      .where(eq(workflowStepExecutions.id, stepId))
      .returning({ executionId: workflowStepExecutions.executionId });

    if (row) {
      await this.db
        .update(workflowExecutions)
        .set({ lastHeartbeatAt: now })
        .where(eq(workflowExecutions.id, row.executionId));
    }
  }

  async recordStepFailed(stepId: string, errorMessage: string): Promise<void> {
    const now = new Date();
    await this.db
      .update(workflowStepExecutions)
      .set({
        status: "failed",
        errorMessage,
        finishedAt: now,
      })
      .where(eq(workflowStepExecutions.id, stepId));
  }

  async updateStepStatus(
    stepId: string,
    status: WorkflowStepStatus,
    errorMessage?: string | null,
  ): Promise<void> {
    await this.db
      .update(workflowStepExecutions)
      .set({
        status,
        ...(errorMessage !== undefined ? { errorMessage } : {}),
        ...(status === "compensated" || status === "comp_failed" ? { finishedAt: new Date() } : {}),
      })
      .where(eq(workflowStepExecutions.id, stepId));
  }

  async listSteps(executionId: string): Promise<WorkflowStepExecutionDTO[]> {
    const rows = await this.db
      .select()
      .from(workflowStepExecutions)
      .where(eq(workflowStepExecutions.executionId, executionId))
      .orderBy(asc(workflowStepExecutions.stepIndex));

    return rows.map((r) => this.toStepDTO(r));
  }

  async listRecoverableRuns(staleBefore: Date, limit = 25): Promise<WorkflowExecutionDTO[]> {
    const rows = await this.db
      .select()
      .from(workflowExecutions)
      .where(
        and(
          inArray(workflowExecutions.status, ["running", "compensating"]),
          or(
            lte(workflowExecutions.lastHeartbeatAt, staleBefore),
            and(
              sql`${workflowExecutions.lastHeartbeatAt} IS NULL`,
              lte(workflowExecutions.createdAt, staleBefore),
            ),
          ),
        ),
      )
      .orderBy(asc(workflowExecutions.createdAt))
      .limit(limit);

    return rows.map((r) => this.toDTO(r));
  }

  async list(limit = 50, offset = 0): Promise<WorkflowExecutionDTO[]> {
    const rows = await this.db
      .select()
      .from(workflowExecutions)
      .orderBy(desc(workflowExecutions.createdAt))
      .limit(limit)
      .offset(offset);

    return rows.map((r) => this.toDTO(r));
  }

  async listAll(): Promise<WorkflowExecutionDTO[]> {
    const rows = await this.db
      .select()
      .from(workflowExecutions)
      .orderBy(desc(workflowExecutions.createdAt));

    return rows.map((r) => this.toDTO(r));
  }

  async listPaginated(
    params: WorkflowExecutionListParams = {},
  ): Promise<{ executions: WorkflowExecutionDTO[]; count: number }> {
    const limit = params.limit ?? 20;
    const offset = params.offset ?? 0;
    const conditions: SQL[] = [];

    if (params.status) {
      conditions.push(eq(workflowExecutions.status, params.status));
    }

    if (params.createdAfter) {
      conditions.push(gte(workflowExecutions.createdAt, params.createdAfter));
    }

    if (params.createdBefore) {
      conditions.push(lte(workflowExecutions.createdAt, params.createdBefore));
    }

    const trimmedQuery = params.q?.trim();

    if (trimmedQuery) {
      const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
      const searchCond = or(
        ilike(workflowExecutions.id, pattern),
        ilike(workflowExecutions.workflowName, pattern),
        ilike(workflowExecutions.status, pattern),
        ilike(workflowExecutions.activeStep, pattern),
        ilike(workflowExecutions.errorMessage, pattern),
      );

      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const direction = params.direction === "asc" ? asc : desc;
    const orderBy = (() => {
      if (params.sort === "workflowName") {
        return [direction(workflowExecutions.workflowName), asc(workflowExecutions.id)];
      }
      if (params.sort === "status") {
        return [direction(workflowExecutions.status), asc(workflowExecutions.id)];
      }
      if (params.sort === "durationMs") {
        return [direction(workflowExecutions.durationMs), asc(workflowExecutions.id)];
      }
      if (params.sort === "finishedAt") {
        return [direction(workflowExecutions.finishedAt), asc(workflowExecutions.id)];
      }
      if (params.sort === "createdAt") {
        return [direction(workflowExecutions.createdAt), asc(workflowExecutions.id)];
      }
      return [desc(workflowExecutions.createdAt), asc(workflowExecutions.id)];
    })();

    const [rows, countRows] = await Promise.all([
      whereClause
        ? this.db
            .select()
            .from(workflowExecutions)
            .where(whereClause)
            .orderBy(...orderBy)
            .limit(limit)
            .offset(offset)
        : this.db
            .select()
            .from(workflowExecutions)
            .orderBy(...orderBy)
            .limit(limit)
            .offset(offset),
      whereClause
        ? this.db
            .select({ count: sql<number>`count(*)::int` })
            .from(workflowExecutions)
            .where(whereClause)
        : this.db.select({ count: sql<number>`count(*)::int` }).from(workflowExecutions),
    ]);

    return {
      executions: rows.map((r) => this.toDTO(r)),
      count: Number(countRows[0]?.count ?? 0),
    };
  }

  async count(): Promise<number> {
    const [row] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(workflowExecutions);

    return row?.total ?? 0;
  }

  async findById(id: string): Promise<WorkflowExecutionDTO | null> {
    const rows = await this.db
      .select()
      .from(workflowExecutions)
      .where(eq(workflowExecutions.id, id))
      .limit(1);

    if (!rows[0]) {
      return null;
    }

    const steps = await this.listSteps(id);

    return this.toDTO(rows[0], steps);
  }
}
