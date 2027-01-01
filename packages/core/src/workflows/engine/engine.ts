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
  WorkflowStepTimeoutError,
} from "@zay/types";
import { nonCriticalError, zayLogger } from "#kernel/logger";
import { unwrapStepResult } from "./builders.js";
import { formatError, invokeWithTimeout, sleep } from "./step-runner.js";

interface CompletedStepRecord {
  stepId: string;
  step: WorkflowStep<unknown, unknown, unknown>;
  compensateInput: unknown;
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
    const existing = this.definitions.get(workflow.name);

    if (existing) {
      if (existing === (workflow as WorkflowDefinition<unknown, unknown>)) {
        return;
      }

      throw new Error(
        `Workflow "${workflow.name}" is already registered and cannot be overwritten`,
      );
    }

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

    const isAfterHook = hookName.endsWith(":after");
    const hookTimeoutMs = 10_000;

    for (const handler of handlers) {
      let clonedPayload = payload;

      if (payload !== null && payload !== undefined && typeof payload === "object") {
        try {
          clonedPayload = structuredClone(payload);
        } catch {
          clonedPayload = payload;
        }
      }

      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        await Promise.race([
          Promise.resolve().then(() => handler(clonedPayload, { ...ctx })),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error(`Workflow hook "${hookName}" timed out after ${hookTimeoutMs}ms`));
            }, hookTimeoutMs);
            timer.unref?.();
          }),
        ]);
      } catch (error) {
        if (isAfterHook) {
          zayLogger.error("[Workflow] Failed to execute post-commit hook", {
            hookName,
            error,
          });
        } else {
          throw error;
        }
      } finally {
        if (timer) {
          clearTimeout(timer);
        }
      }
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

  private async recordStepStartAttempt(
    workflowName: string,
    runId: string,
    stepId: string,
    stepName: string,
    stepIndex: number,
    stepInput: unknown,
    attempt: number,
  ): Promise<void> {
    if (!this.executionRepo) {
      return;
    }

    try {
      await this.executionRepo.recordStepStart({
        id: stepId,
        executionId: runId,
        stepName,
        stepIndex,
        inputSnapshot: stepInput,
        attempt,
      });
    } catch (err) {
      throw new WorkflowPersistenceError(`recordStepStart:${workflowName}:${stepName}`, err);
    }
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
    const onLateCompletion = step.compensate
      ? async (lateValue: StepResponse<TStepOut, TComp> | TStepOut) => {
          const { compensateInput } = unwrapStepResult(lateValue);
          await step.compensate?.(compensateInput, stepCtx);
        }
      : undefined;
    let lastError: unknown;

    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
      await this.recordStepStartAttempt(
        workflowName,
        runId,
        stepId,
        step.name,
        stepIndex,
        stepInput,
        attempt,
      );

      try {
        return await invokeWithTimeout(
          (signal) => Promise.resolve(step.invoke(stepInput, { ...stepCtx, signal })),
          step.name,
          step.options?.timeoutMs,
          onLateCompletion,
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

    await this.executionRepo?.recordStepFailed(stepId, formatError(lastError)).catch((error) => {
      zayLogger.error("[Workflow] Failed to record step failure", {
        workflowName,
        stepName: step.name,
        stepId,
        error,
      });
    });

    throw lastError;
  }

  private async initializeExecutionLedger<TInput, TOutput>(
    workflow: WorkflowDefinition<TInput, TOutput>,
    runId: string,
    isResume: boolean,
    persistedMetadata: Record<string, unknown>,
  ): Promise<Map<number, { stepName: string; outputSnapshot: unknown; compensateInput: unknown }>> {
    const priorSteps = new Map<
      number,
      { stepName: string; outputSnapshot: unknown; compensateInput: unknown }
    >();

    if (!this.executionRepo) {
      return priorSteps;
    }

    if (!isResume) {
      try {
        await this.executionRepo.recordStart({
          id: runId,
          workflowName: workflow.name,
          metadata: persistedMetadata,
        });
      } catch (err) {
        throw new WorkflowPersistenceError("recordStart", err);
      }
      return priorSteps;
    }

    const priorRun = await this.executionRepo.findById(runId);

    if (!priorRun) {
      throw new Error(`Cannot resume workflow "${workflow.name}" (${runId}): execution not found`);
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

    return priorSteps;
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

    if (this.activeExecutions.has(runId)) {
      throw new Error(`Workflow execution "${runId}" is already running in this process`);
    }

    this.activeExecutions.add(runId);

    let priorSteps: Map<
      number,
      { stepName: string; outputSnapshot: unknown; compensateInput: unknown }
    >;

    try {
      priorSteps = await this.initializeExecutionLedger(
        workflow,
        runId,
        isResume,
        persistedMetadata,
      );
    } catch (initErr) {
      this.activeExecutions.delete(runId);
      throw initErr;
    }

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

        if (completedPrior) {
          if (completedPrior.stepName !== step.name) {
            throw new Error(
              `Cannot resume workflow "${workflow.name}" (${runId}): step index ${currentIndex} expected "${completedPrior.stepName}" but encountered "${step.name}"`,
            );
          }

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

    let output: TOutput;

    try {
      await stepCtx.emitHook(`${workflow.name}:before`, input);
      output = await workflow.handler(input, helper);
    } catch (causeError) {
      await this.executionRepo
        ?.markExecutionStatus(runId, "compensating")
        .catch((err) => nonCriticalError("workflow", err));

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
        .catch((error) => {
          zayLogger.error("[Workflow] Failed to record workflow failure", {
            workflowName: workflow.name,
            runId,
            error,
          });
        });

      this.activeExecutions.delete(runId);

      throw new WorkflowExecutionError({
        workflowName: workflow.name,
        runId,
        failedStep: activeStepName,
        causeError,
        compensations,
      });
    }

    // Workflow business steps committed; never roll back committed work on post-commit ledger failure,
    // but still surface WorkflowPersistenceError so callers do not assume durable ledger completion.
    try {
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

      await stepCtx.emitHook(`${workflow.name}:after`, { input, output });

      return {
        runId,
        workflowName: workflow.name,
        output,
        executedSteps,
      };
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
        .catch((err) => nonCriticalError("workflow", err));

      try {
        await entry.step.compensate(entry.compensateInput, stepCtx);
        await this.executionRepo
          ?.updateStepStatus(entry.stepId, "compensated")
          .catch((err) => nonCriticalError("workflow", err));
        compensations.push({
          stepName: entry.step.name,
          status: "compensated",
        });
      } catch (compError) {
        await this.executionRepo
          ?.updateStepStatus(entry.stepId, "comp_failed", formatError(compError))
          .catch((err) => nonCriticalError("workflow", err));
        compensations.push({
          stepName: entry.step.name,
          status: "failed",
          error: compError,
        });
      }
    }

    return compensations;
  }

  private buildCompensationPlan(
    persistedSteps: Array<{
      id: string;
      stepName: string;
      status: string;
      compensateInput: unknown;
    }>,
    stepMap: Map<string, WorkflowStep<unknown, unknown, unknown>> | undefined,
  ): {
    stack: CompletedStepRecord[];
    executedSteps: string[];
    missingSteps: string[];
    inFlightSteps: string[];
  } {
    const executedStatuses = new Set(["completed", "compensating", "comp_failed", "compensated"]);
    const compensatableStatuses = new Set(["completed", "compensating", "comp_failed"]);
    const stack: CompletedStepRecord[] = [];
    const executedSteps: string[] = [];
    const missingSteps: string[] = [];
    const inFlightSteps: string[] = [];

    for (const row of persistedSteps) {
      if (row.status === "running") {
        inFlightSteps.push(row.stepName);
        continue;
      }

      if (executedStatuses.has(row.status)) {
        executedSteps.push(row.stepName);
      }

      if (!compensatableStatuses.has(row.status)) {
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

    return { stack, executedSteps, missingSteps, inFlightSteps };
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

    this.activeCompensations.add(executionId);

    try {
      const run = await this.executionRepo.findById(executionId);

      if (!run) {
        return null;
      }

      if (run.status === "completed" || run.status === "compensated") {
        return run;
      }

      if (this.executionRepo.claimForCompensation) {
        const claimed = await this.executionRepo.claimForCompensation(executionId, options);

        if (!claimed) {
          return await this.executionRepo.findById(executionId);
        }
      } else {
        await this.executionRepo.markExecutionStatus(executionId, "compensating");
      }

      const startedAt = new Date(run.createdAt).getTime();
      const persistedSteps = await this.executionRepo.listSteps(executionId);
      const { stack, executedSteps, missingSteps, inFlightSteps } = this.buildCompensationPlan(
        persistedSteps,
        this.stepsByWorkflow.get(run.workflowName),
      );

      const ctx = this.buildContext(
        run.workflowName,
        run.id,
        (run.metadata ?? {}) as Record<string, unknown>,
      );
      const compensations = await this.runCompensations(stack, ctx);
      const finalCompensations = this.mergeCompensationOutcomes(run.compensations, compensations);
      const allOk =
        missingSteps.length === 0 &&
        inFlightSteps.length === 0 &&
        finalCompensations.every((c) => c.status === "compensated");
      const errorMessage = this.resolveCompensationErrorMessage(
        missingSteps,
        inFlightSteps,
        run.errorMessage,
      );

      await this.executionRepo.recordFinish(run.id, {
        status: allOk ? "compensated" : "failed",
        executedSteps: run.executedSteps.length > 0 ? run.executedSteps : executedSteps,
        compensations: finalCompensations,
        errorMessage,
        durationMs: Math.max(0, Date.now() - startedAt),
      });

      return await this.executionRepo.findById(run.id);
    } finally {
      this.activeCompensations.delete(executionId);
    }
  }

  private resolveCompensationErrorMessage(
    missingSteps: string[],
    inFlightSteps: string[],
    priorError?: string | null,
  ): string {
    if (missingSteps.length > 0) {
      return `Missing step definitions for compensation: ${missingSteps.join(", ")}`;
    }

    if (inFlightSteps.length > 0) {
      return `In-flight step(s) interrupted before completion (reconciliation required): ${inFlightSteps.join(", ")}`;
    }

    return priorError ?? "Recovered from interrupted workflow execution";
  }

  private mergeCompensationOutcomes(
    prior: WorkflowExecutionDTO["compensations"] | undefined,
    outcomes: CompensationOutcome[],
  ): Array<{ stepName: string; status: "compensated" | "failed"; error?: string }> {
    const merged = new Map((prior ?? []).map((entry) => [entry.stepName, entry]));

    for (const outcome of outcomes) {
      merged.set(outcome.stepName, {
        stepName: outcome.stepName,
        status: outcome.status,
        error: outcome.error !== undefined ? formatError(outcome.error) : undefined,
      });
    }

    return Array.from(merged.values());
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
