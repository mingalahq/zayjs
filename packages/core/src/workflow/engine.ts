import { generateEntityId } from "@zay/db";
import type { WorkflowExecutionRepository } from "@zay/db/internal";
import {
  type AnyWorkflowStep,
  type CompensationOutcome,
  type StepContext,
  type StepResponse,
  type WorkflowDefinition,
  type WorkflowEngineLike,
  type WorkflowExecuteOptions,
  type WorkflowExecutionDTO,
  WorkflowExecutionError,
  type WorkflowHookContext,
  type WorkflowHookHandler,
  WorkflowPersistenceError,
  type WorkflowRecoverySummary,
  type WorkflowResult,
  type WorkflowRunHelper,
  type WorkflowStep,
  type WorkflowStepOptions,
  WorkflowStepTimeoutError,
} from "@zay/types";
import { logNonCriticalError, zayLogger } from "#kernel/logger";

export function stepResponse<TOutput, TCompensate = TOutput>(
  output: TOutput,
  compensateInput?: TCompensate,
): StepResponse<TOutput, TCompensate> {
  return {
    __brand: "ZayStepResponse",
    output,
    compensateInput: (compensateInput === undefined ? output : compensateInput) as TCompensate,
  };
}

function isStepResponse<TOutput, TCompensate>(
  value: StepResponse<TOutput, TCompensate> | TOutput,
): value is StepResponse<TOutput, TCompensate> {
  return (
    typeof value === "object" &&
    value !== null &&
    "__brand" in value &&
    (value as { __brand?: unknown }).__brand === "ZayStepResponse"
  );
}

function unwrapStepResult<TOutput, TCompensate>(
  raw: StepResponse<TOutput, TCompensate> | TOutput,
): { output: TOutput; compensateInput: TCompensate } {
  if (isStepResponse(raw)) {
    return {
      output: raw.output,
      compensateInput: raw.compensateInput,
    };
  }

  return {
    output: raw,
    // When a step returns a bare TOutput instead of stepResponse(), TCompensate defaults to TOutput.
    compensateInput: raw as TOutput & TCompensate,
  };
}

export function createStep<TInput, TOutput, TCompensate = TOutput>(
  name: string,
  invoke: (
    input: TInput,
    ctx: StepContext,
  ) =>
    | Promise<StepResponse<TOutput, TCompensate> | TOutput>
    | StepResponse<TOutput, TCompensate>
    | TOutput,
  compensate?: (compensateInput: TCompensate, ctx: StepContext) => Promise<void> | void,
  options?: WorkflowStepOptions,
): WorkflowStep<TInput, TOutput, TCompensate> {
  return {
    name,
    ...(options ? { options } : {}),
    async invoke(input, ctx) {
      return await invoke(input, ctx);
    },
    compensate,
  };
}

export function createWorkflow<TInput, TOutput>(
  name: string,
  handler: (input: TInput, helper: WorkflowRunHelper) => Promise<TOutput>,
  steps?: ReadonlyArray<AnyWorkflowStep>,
): WorkflowDefinition<TInput, TOutput> {
  return {
    name,
    ...(steps ? { steps } : {}),
    handler,
  };
}

interface CompletedStepRecord {
  stepId: string;
  step: WorkflowStep<unknown, unknown, unknown>;
  compensateInput: unknown;
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function invokeWithTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  stepName: string,
  timeoutMs?: number,
  onLateResolution?: (value: T) => void | Promise<void>,
): Promise<T> {
  const controller = new AbortController();

  if (!timeoutMs || timeoutMs <= 0) {
    return await fn(controller.signal);
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const stepPromise = fn(controller.signal);
  stepPromise.then(
    (value) => {
      if (timedOut && onLateResolution) {
        void (async () => {
          try {
            await onLateResolution(value);
          } catch (err) {
            zayLogger.error(
              `[zay:workflow] Late-resolution compensation failed for timed-out step "${stepName}":`,
              err,
            );
          }
        })();
      }
    },
    () => {
      // Rejection after timeout is expected when the operation honors AbortSignal.
    },
  );

  try {
    return await Promise.race([
      stepPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new WorkflowStepTimeoutError(stepName, timeoutMs));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Durable Saga Workflow Engine with:
 * - Strict per-step DB checkpoints (`workflow_step_execution`)
 * - Step-level timeouts (`AbortSignal` + `WorkflowStepTimeoutError`) and exponential backoff retries
 * - Atomic crash-recovery & idempotent manual compensation from persisted step snapshots
 * - Strict LIFO rollbacks & extensible before/after/mid-workflow hooks
 */
export class WorkflowEngine implements WorkflowEngineLike {
  private readonly hooks = new Map<string, Set<WorkflowHookHandler<unknown>>>();
  private readonly definitions = new Map<string, WorkflowDefinition<unknown, unknown>>();
  private readonly stepsByWorkflow = new Map<
    string,
    Map<string, WorkflowStep<unknown, unknown, unknown>>
  >();
  private readonly activeCompensations = new Set<string>();
  private readonly activeExecutions = new Set<string>();

  constructor(private readonly executionRepo?: WorkflowExecutionRepository) {}

  registerWorkflow<TInput, TOutput>(workflow: WorkflowDefinition<TInput, TOutput>): void {
    this.definitions.set(workflow.name, workflow as WorkflowDefinition<unknown, unknown>);

    if (workflow.steps) {
      for (const step of workflow.steps) {
        this.registerStep(workflow.name, step);
      }
    }
  }

  private registerStep(workflowName: string, step: AnyWorkflowStep): void {
    let map = this.stepsByWorkflow.get(workflowName);

    if (!map) {
      map = new Map();
      this.stepsByWorkflow.set(workflowName, map);
    }

    map.set(step.name, step as WorkflowStep<unknown, unknown, unknown>);
  }

  onHook<TPayload = unknown>(hookName: string, handler: WorkflowHookHandler<TPayload>): () => void {
    const handlers = this.hooks.get(hookName) ?? new Set();
    const wrapped = handler as WorkflowHookHandler<unknown>;
    handlers.add(wrapped);
    this.hooks.set(hookName, handlers);

    return () => {
      handlers.delete(wrapped);
    };
  }

  private async triggerHook(
    hookName: string,
    payload: unknown,
    ctx: WorkflowHookContext,
  ): Promise<void> {
    const handlers = this.hooks.get(hookName);

    if (!handlers || handlers.size === 0) {
      return;
    }

    for (const handler of handlers) {
      await handler(payload, ctx);
    }
  }

  private buildContext(
    workflowName: string,
    runId: string,
    metadata: Record<string, unknown>,
  ): StepContext {
    const hookCtx: WorkflowHookContext = { workflowName, runId, metadata };
    return {
      workflowName,
      runId,
      metadata,
      emitHook: async <TPayload = unknown>(hookName: string, payload: TPayload) => {
        await this.triggerHook(hookName, payload, hookCtx);
      },
    };
  }

  private async runWithRetry<TStepIn, TStepOut, TComp>(
    workflowName: string,
    runId: string,
    step: WorkflowStep<TStepIn, TStepOut, TComp>,
    stepId: string,
    stepIndex: number,
    stepInput: TStepIn,
    stepCtx: StepContext,
  ): Promise<StepResponse<TStepOut, TComp> | TStepOut> {
    const maxRetries = Math.max(0, step.options?.maxRetries ?? 0);
    const baseDelay = Math.max(0, step.options?.retryDelayMs ?? 50);
    const backoffMultiplier = Math.max(1, step.options?.backoffMultiplier ?? 2);
    const maxRetryDelayMs = Math.max(baseDelay, step.options?.maxRetryDelayMs ?? 30_000);
    const retryOnTimeout = step.options?.retryOnTimeout ?? false;
    let lastError: unknown;

    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
      if (this.executionRepo) {
        try {
          await this.executionRepo.recordStepStart({
            id: stepId,
            executionId: runId,
            stepName: step.name,
            stepIndex,
            inputSnapshot: stepInput,
            attempt,
          });
        } catch (err) {
          throw new WorkflowPersistenceError(`recordStepStart:${workflowName}:${step.name}`, err);
        }
      }

      try {
        return await invokeWithTimeout(
          (signal) => Promise.resolve(step.invoke(stepInput, { ...stepCtx, signal })),
          step.name,
          step.options?.timeoutMs,
          step.compensate
            ? async (lateValue) => {
                const { compensateInput } = unwrapStepResult(lateValue);

                await step.compensate?.(compensateInput, stepCtx);
              }
            : undefined,
        );
      } catch (err) {
        lastError = err;

        if (err instanceof WorkflowStepTimeoutError && !retryOnTimeout) {
          break;
        }

        if (attempt <= maxRetries) {
          const delayMs = Math.min(
            maxRetryDelayMs,
            Math.round(baseDelay * backoffMultiplier ** (attempt - 1)),
          );
          await sleep(delayMs);
        }
      }
    }

    await this.executionRepo?.recordStepFailed(stepId, formatError(lastError)).catch((err) => {
      zayLogger.error(
        `[zay:workflow:${workflowName}] Failed to record step failure for "${step.name}":`,
        err,
      );
    });

    throw lastError;
  }

  async execute<TInput, TOutput>(
    workflow: WorkflowDefinition<TInput, TOutput>,
    input: TInput,
    metadata: Record<string, unknown> = {},
    options: WorkflowExecuteOptions = {},
  ): Promise<WorkflowResult<TOutput>> {
    this.registerWorkflow(workflow);

    const isResume = Boolean(options.resumeExecutionId);
    const runId = options.resumeExecutionId ?? generateEntityId("wfr");
    const startedAt = Date.now();
    const completedStack: CompletedStepRecord[] = [];
    const executedSteps: string[] = [];
    let activeStepName = "<workflow>";
    let stepIndex = 0;

    const persistedMetadata: Record<string, unknown> = {
      ...metadata,
      ...(workflow.version ? { __workflowVersion: workflow.version } : {}),
    };

    const priorSteps = new Map<
      number,
      { stepName: string; outputSnapshot: unknown; compensateInput: unknown }
    >();

    if (isResume && this.executionRepo) {
      const priorRun = await this.executionRepo.findById(runId);

      if (!priorRun) {
        throw new Error(
          `Cannot resume workflow "${workflow.name}" (${runId}): execution not found`,
        );
      }

      if (
        priorRun.status === "completed" ||
        priorRun.status === "compensated" ||
        priorRun.status === "compensating"
      ) {
        throw new Error(
          `Cannot resume workflow "${workflow.name}" (${runId}): execution is already in "${priorRun.status}" status`,
        );
      }

      if (
        workflow.version &&
        priorRun.metadata &&
        typeof priorRun.metadata.__workflowVersion === "string" &&
        priorRun.metadata.__workflowVersion !== workflow.version
      ) {
        throw new Error(
          `Cannot resume workflow "${workflow.name}" (${runId}): persisted version "${priorRun.metadata.__workflowVersion}" does not match current version "${workflow.version}"`,
        );
      }

      const existing = await this.executionRepo.listSteps(runId);

      for (const s of existing) {
        if (s.status === "completed") {
          priorSteps.set(s.stepIndex, {
            stepName: s.stepName,
            outputSnapshot: s.outputSnapshot,
            compensateInput: s.compensateInput,
          });
        }
      }

      try {
        await this.executionRepo.markExecutionStatus(runId, "running");
      } catch (err) {
        throw new WorkflowPersistenceError("markExecutionStatus:resume", err);
      }
    } else if (this.executionRepo) {
      try {
        await this.executionRepo.recordStart({
          id: runId,
          workflowName: workflow.name,
          metadata: persistedMetadata,
        });
      } catch (err) {
        throw new WorkflowPersistenceError("recordStart", err);
      }
    }

    if (this.activeExecutions.has(runId)) {
      throw new Error(`Workflow execution "${runId}" is already running in this process`);
    }

    this.activeExecutions.add(runId);

    const stepCtx = this.buildContext(workflow.name, runId, metadata);

    const helper: WorkflowRunHelper = {
      runId,
      metadata,
      emitHook: stepCtx.emitHook,
      runStep: async <TStepIn, TStepOut, TComp>(
        step: WorkflowStep<TStepIn, TStepOut, TComp>,
        stepInput: TStepIn,
      ): Promise<TStepOut> => {
        this.registerStep(workflow.name, step);
        activeStepName = step.name;
        const currentIndex = stepIndex++;
        const stepId = `${runId}:${currentIndex}:${step.name}`;

        const completedPrior = priorSteps.get(currentIndex);

        if (completedPrior && completedPrior.stepName === step.name) {
          executedSteps.push(step.name);
          completedStack.push({
            stepId,
            step: step as WorkflowStep<unknown, unknown, unknown>,
            compensateInput: completedPrior.compensateInput,
          });

          return completedPrior.outputSnapshot as TStepOut;
        }

        const raw = await this.runWithRetry(
          workflow.name,
          runId,
          step,
          stepId,
          currentIndex,
          stepInput,
          stepCtx,
        );
        const { output, compensateInput } = unwrapStepResult(raw);

        // Register in completedStack BEFORE checkpointing so a checkpoint failure still compensates this step
        completedStack.push({
          stepId,
          step: step as WorkflowStep<unknown, unknown, unknown>,
          compensateInput,
        });

        if (this.executionRepo) {
          try {
            await this.executionRepo.recordStepComplete(stepId, {
              outputSnapshot: output,
              compensateInput,
            });
          } catch (err) {
            throw new WorkflowPersistenceError(`recordStepComplete:${step.name}`, err);
          }
        }

        executedSteps.push(step.name);

        return output;
      },
    };

    try {
      await stepCtx.emitHook(`${workflow.name}:before`, input);
      const output = await workflow.handler(input, helper);
      await stepCtx.emitHook(`${workflow.name}:after`, { input, output });

      if (this.executionRepo) {
        try {
          await this.executionRepo.recordFinish(runId, {
            status: "completed",
            executedSteps,
            compensations: [],
            errorMessage: null,
            durationMs: Date.now() - startedAt,
          });
        } catch (err) {
          throw new WorkflowPersistenceError("recordFinish:completed", err);
        }
      }

      return {
        runId,
        workflowName: workflow.name,
        output,
        executedSteps,
      };
    } catch (causeError) {
      await this.executionRepo
        ?.markExecutionStatus(runId, "compensating")
        .catch((err) => logNonCriticalError("workflow", err));

      const compensations = await this.runCompensations(completedStack, stepCtx);

      let ledgerStatus: "compensated" | "failed" = "failed";

      if (compensations.length > 0 && compensations.every((c) => c.status === "compensated")) {
        ledgerStatus = "compensated";
      }

      await this.executionRepo
        ?.recordFinish(runId, {
          status: ledgerStatus,
          executedSteps,
          compensations: compensations.map((c) => ({
            stepName: c.stepName,
            status: c.status,
            error: c.error !== undefined ? formatError(c.error) : undefined,
          })),
          errorMessage: formatError(causeError),
          durationMs: Date.now() - startedAt,
        })
        .catch((err) => {
          zayLogger.error("[zay:workflow] Failed to record workflow failure:", err);
        });

      throw new WorkflowExecutionError({
        workflowName: workflow.name,
        runId,
        failedStep: activeStepName,
        causeError,
        compensations,
      });
    } finally {
      this.activeExecutions.delete(runId);
    }
  }

  private async runCompensations(
    completedStack: CompletedStepRecord[],
    stepCtx: StepContext,
  ): Promise<CompensationOutcome[]> {
    const compensations: CompensationOutcome[] = [];

    for (let i = completedStack.length - 1; i >= 0; i--) {
      const entry = completedStack[i]!;

      if (!entry.step.compensate) {
        continue;
      }

      await this.executionRepo
        ?.updateStepStatus(entry.stepId, "compensating")
        .catch((err) => logNonCriticalError("workflow", err));

      try {
        await entry.step.compensate(entry.compensateInput, stepCtx);
        await this.executionRepo
          ?.updateStepStatus(entry.stepId, "compensated")
          .catch((err) => logNonCriticalError("workflow", err));
        compensations.push({
          stepName: entry.step.name,
          status: "compensated",
        });
      } catch (compError) {
        await this.executionRepo
          ?.updateStepStatus(entry.stepId, "comp_failed", formatError(compError))
          .catch((err) => logNonCriticalError("workflow", err));
        compensations.push({
          stepName: entry.step.name,
          status: "failed",
          error: compError,
        });
      }
    }

    return compensations;
  }

  /**
   * Compensates an interrupted, failed, or stuck workflow execution from its persisted step checkpoints.
   * Uses an in-process mutex + atomic DB claim to prevent double compensation, and retries `comp_failed` steps.
   */
  async compensateExecution(
    executionId: string,
    options?: { allowStaleCompensatingBefore?: Date },
  ): Promise<WorkflowExecutionDTO | null> {
    if (!this.executionRepo) {
      return null;
    }

    if (this.activeCompensations.has(executionId) || this.activeExecutions.has(executionId)) {
      return await this.executionRepo.findById(executionId);
    }

    const run = await this.executionRepo.findById(executionId);

    if (!run) {
      return null;
    }

    if (run.status === "completed" || run.status === "compensated") {
      return run;
    }

    this.activeCompensations.add(executionId);

    try {
      if (this.executionRepo.claimForCompensation) {
        const claimed = await this.executionRepo.claimForCompensation(executionId, options);

        if (!claimed) {
          return await this.executionRepo.findById(executionId);
        }
      } else {
        await this.executionRepo.markExecutionStatus(executionId, "compensating");
      }

      const startedAt = new Date(run.createdAt).getTime();
      const stepMap = this.stepsByWorkflow.get(run.workflowName);
      const persistedSteps = await this.executionRepo.listSteps(executionId);
      const stack: CompletedStepRecord[] = [];
      const executedSteps = persistedSteps
        .filter(
          (s) =>
            s.status === "completed" ||
            s.status === "compensating" ||
            s.status === "comp_failed" ||
            s.status === "compensated",
        )
        .map((s) => s.stepName);

      const missingSteps: string[] = [];

      for (const row of persistedSteps) {
        if (
          row.status !== "completed" &&
          row.status !== "compensating" &&
          row.status !== "comp_failed"
        ) {
          continue;
        }

        const stepDef = stepMap?.get(row.stepName);

        if (stepDef) {
          stack.push({
            stepId: row.id,
            step: stepDef,
            compensateInput: row.compensateInput,
          });
        } else {
          missingSteps.push(row.stepName);
        }
      }

      const ctx = this.buildContext(
        run.workflowName,
        run.id,
        (run.metadata ?? {}) as Record<string, unknown>,
      );
      const compensations = await this.runCompensations(stack, ctx);

      const allOk =
        missingSteps.length === 0 && compensations.every((c) => c.status === "compensated");
      const errorMessage =
        missingSteps.length > 0
          ? `Missing step definitions for compensation: ${missingSteps.join(", ")}`
          : (run.errorMessage ?? "Recovered from interrupted workflow execution");

      await this.executionRepo.recordFinish(run.id, {
        status: allOk ? "compensated" : "failed",
        executedSteps: run.executedSteps.length > 0 ? run.executedSteps : executedSteps,
        compensations: compensations.map((c) => ({
          stepName: c.stepName,
          status: c.status,
          error: c.error !== undefined ? formatError(c.error) : undefined,
        })),
        errorMessage,
        durationMs: Math.max(0, Date.now() - startedAt),
      });

      return await this.executionRepo.findById(run.id);
    } finally {
      this.activeCompensations.delete(executionId);
    }
  }

  /**
   * Scans stale `running` / `compensating` workflow runs and safely compensates completed steps.
   */
  async recoverStaleRuns(staleThresholdMs = 60_000): Promise<WorkflowRecoverySummary> {
    if (!this.executionRepo) {
      return { scanned: 0, recovered: 0, failed: 0, skipped: 0, executionIds: [] };
    }

    const cutoff = new Date(Date.now() - Math.max(0, staleThresholdMs));
    const staleRuns = await this.executionRepo.listRecoverableRuns(cutoff);
    let recovered = 0;
    let failed = 0;
    let skipped = 0;
    const executionIds: string[] = [];

    for (const run of staleRuns) {
      if (!this.stepsByWorkflow.has(run.workflowName)) {
        skipped += 1;
        continue;
      }

      const registeredDef = this.definitions.get(run.workflowName);
      const persistedVersion =
        run.metadata && typeof run.metadata.__workflowVersion === "string"
          ? run.metadata.__workflowVersion
          : undefined;

      if (
        registeredDef?.version &&
        persistedVersion &&
        registeredDef.version !== persistedVersion
      ) {
        skipped += 1;
        continue;
      }

      const updated = await this.compensateExecution(run.id, {
        allowStaleCompensatingBefore: cutoff,
      });

      if (updated) {
        executionIds.push(updated.id);

        if (updated.status === "compensated") {
          recovered += 1;
        } else {
          failed += 1;
        }
      }
    }

    return {
      scanned: staleRuns.length,
      recovered,
      failed,
      skipped,
      executionIds,
    };
  }
}
