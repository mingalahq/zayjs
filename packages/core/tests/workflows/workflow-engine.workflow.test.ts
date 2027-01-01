import { PostgresWorkflowExecutionRepository } from "@zay/db/internal";
import {
  WorkflowExecutionError,
  WorkflowPersistenceError,
  WorkflowStepTimeoutError,
} from "@zay/types";
import { describe, expect, it } from "vitest";
import { getKernelInternals } from "#kernel/create-kernel";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";
import { WorkflowEngine } from "#workflow/engine";
import { createTestDbClient, createTestZayKernel } from "../helpers/test-db.js";

describe("WorkflowEngine (Durable Checkpoints + Saga Compensations + Recovery)", () => {
  it("executes multi-step workflows, persists per-step checkpoints, and emits hooks", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    const engine = new WorkflowEngine(repo);
    const trace: string[] = [];

    engine.onHook("completeCart:before", (payload) => {
      trace.push(`before:${(payload as { cartId: string }).cartId}`);
    });
    engine.onHook("orderCreated", (payload) => {
      trace.push(`hook:${(payload as { orderId: string }).orderId}`);
    });
    engine.onHook("completeCart:after", (payload) => {
      const data = payload as { output: { orderId: string } };
      trace.push(`after:${data.output.orderId}`);
    });

    const reserveStep = createStep(
      "reserve-inventory",
      async (cartId: string) => {
        trace.push(`step:reserve:${cartId}`);
        return stepResponse({ reservationId: "res_1" }, "res_1");
      },
      async (reservationId) => {
        trace.push(`compensate:reserve:${reservationId}`);
      },
    );

    const createOrderStep = createStep(
      "create-order",
      async (input: { cartId: string; reservationId: string }, ctx) => {
        trace.push(`step:order:${input.cartId}:${input.reservationId}`);
        const orderId = "ord_100";
        await ctx.emitHook("orderCreated", { orderId });

        return stepResponse({ orderId }, orderId);
      },
      async (orderId) => {
        trace.push(`compensate:order:${orderId}`);
      },
    );

    const completeCartWorkflow = createWorkflow(
      "completeCart",
      async (input: { cartId: string }, helper) => {
        const { reservationId } = await helper.runStep(reserveStep, input.cartId);
        return helper.runStep(createOrderStep, {
          cartId: input.cartId,
          reservationId,
        });
      },
      [reserveStep, createOrderStep],
    );

    const result = await engine.execute(completeCartWorkflow, { cartId: "crt_1" });

    expect(result.output).toEqual({ orderId: "ord_100" });
    expect(result.executedSteps).toEqual(["reserve-inventory", "create-order"]);
    expect(trace).toEqual([
      "before:crt_1",
      "step:reserve:crt_1",
      "step:order:crt_1:res_1",
      "hook:ord_100",
      "after:ord_100",
    ]);

    const stored = await repo.findById(result.runId);
    expect(stored?.status).toBe("completed");
    expect(stored?.steps).toHaveLength(2);
    expect(stored?.steps?.[0]).toMatchObject({
      stepName: "reserve-inventory",
      stepIndex: 0,
      status: "completed",
      outputSnapshot: { reservationId: "res_1" },
      compensateInput: "res_1",
    });
    expect(stored?.steps?.[1]).toMatchObject({
      stepName: "create-order",
      stepIndex: 1,
      status: "completed",
      outputSnapshot: { orderId: "ord_100" },
      compensateInput: "ord_100",
    });
  });

  it("retries transient step failures, enforces step timeouts, and rolls back LIFO", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    const engine = new WorkflowEngine(repo);
    let flakyAttempts = 0;

    const flakyStep = createStep(
      "flaky-external-call",
      async () => {
        flakyAttempts += 1;

        if (flakyAttempts < 3) {
          throw new Error("Temporary 503");
        }

        return stepResponse("ok", "undo-flaky");
      },
      async () => {},
      { maxRetries: 2, retryDelayMs: 5 },
    );

    const slowStep = createStep(
      "slow-step",
      async () => {
        await new Promise((r) => setTimeout(r, 80));
        return stepResponse("never");
      },
      undefined,
      { timeoutMs: 15 },
    );

    const wf = createWorkflow(
      "retryAndTimeout",
      async (_: null, helper) => {
        await helper.runStep(flakyStep, undefined);
        await helper.runStep(slowStep, undefined);

        return "unreachable";
      },
      [flakyStep, slowStep],
    );

    let caught: unknown;

    try {
      await engine.execute(wf, null);
    } catch (err) {
      caught = err;
    }

    expect(flakyAttempts).toBe(3);
    expect(caught).toBeInstanceOf(WorkflowExecutionError);
    const err = caught as WorkflowExecutionError;
    expect(err.failedStep).toBe("slow-step");
    expect(String(err.causeError)).toContain("timed out after 15ms");
    expect(err.compensations).toEqual([{ stepName: "flaky-external-call", status: "compensated" }]);

    const run = await repo.findById(err.runId);
    expect(run?.status).toBe("compensated");
    expect(run?.steps?.[0]).toMatchObject({
      stepName: "flaky-external-call",
      attempt: 3,
      status: "compensated",
    });
    expect(run?.steps?.[1]).toMatchObject({
      stepName: "slow-step",
      status: "failed",
    });
  });

  it("recovers crashed running executions across restarts via persisted step checkpoints", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    const compensatedLog: string[] = [];

    const buildWorkflow = () => {
      const stepA = createStep(
        "allocate-stock",
        async (qty: number) => stepResponse(`alloc_${qty}`, `alloc_${qty}`),
        async (allocId) => {
          compensatedLog.push(`release:${allocId}`);
        },
      );
      const stepB = createStep(
        "charge-wallet",
        async (amount: number) => stepResponse(`tx_${amount}`, `tx_${amount}`),
        async (txId) => {
          compensatedLog.push(`void:${txId}`);
        },
      );

      return createWorkflow(
        "crashedCheckout",
        async (_: null, helper) => {
          await helper.runStep(stepA, 2);
          await helper.runStep(stepB, 5000);

          return "done";
        },
        [stepA, stepB],
      );
    };

    // Simulate an interrupted process that wrote 2 completed checkpoints before crashing mid-step 2
    await repo.recordStart({ id: "wfr_crashed_1", workflowName: "crashedCheckout" });
    await repo.recordStepStart({
      id: "wfr_crashed_1:0:allocate-stock",
      executionId: "wfr_crashed_1",
      stepName: "allocate-stock",
      stepIndex: 0,
      inputSnapshot: 2,
      attempt: 1,
    });
    await repo.recordStepComplete("wfr_crashed_1:0:allocate-stock", {
      outputSnapshot: "alloc_2",
      compensateInput: "alloc_2",
    });
    await repo.recordStepStart({
      id: "wfr_crashed_1:1:charge-wallet",
      executionId: "wfr_crashed_1",
      stepName: "charge-wallet",
      stepIndex: 1,
      inputSnapshot: 5000,
      attempt: 1,
    });
    await repo.recordStepComplete("wfr_crashed_1:1:charge-wallet", {
      outputSnapshot: "tx_5000",
      compensateInput: "tx_5000",
    });
    await repo.recordStepStart({
      id: "wfr_crashed_1:2:confirm-order",
      executionId: "wfr_crashed_1",
      stepName: "confirm-order",
      stepIndex: 2,
      inputSnapshot: {},
      attempt: 1,
    });

    // Fresh WorkflowEngine after server restart
    const restartedEngine = new WorkflowEngine(repo);
    restartedEngine.registerWorkflow(buildWorkflow());

    const summary = await restartedEngine.recoverStaleRuns(0);
    expect(summary).toEqual({
      scanned: 1,
      recovered: 0,
      failed: 1,
      skipped: 0,
      executionIds: ["wfr_crashed_1"],
    });
    expect(compensatedLog).toEqual(["void:tx_5000", "release:alloc_2"]);

    const run = await repo.findById("wfr_crashed_1");
    expect(run?.status).toBe("failed");
    expect(run?.errorMessage).toContain("reconciliation required");
    expect(run?.steps?.map((s) => s.status)).toEqual(["compensated", "compensated", "running"]);

    // A stale execution with no in-flight "running" step (crashed cleanly between steps)
    // compensates fully and transitions to "compensated".
    compensatedLog.length = 0;
    await repo.recordStart({ id: "wfr_crashed_clean", workflowName: "crashedCheckout" });
    await repo.recordStepStart({
      id: "wfr_crashed_clean:0:allocate-stock",
      executionId: "wfr_crashed_clean",
      stepName: "allocate-stock",
      stepIndex: 0,
      inputSnapshot: 3,
      attempt: 1,
    });
    await repo.recordStepComplete("wfr_crashed_clean:0:allocate-stock", {
      outputSnapshot: "alloc_3",
      compensateInput: "alloc_3",
    });

    const cleanSummary = await restartedEngine.recoverStaleRuns(0);
    expect(cleanSummary).toEqual({
      scanned: 1,
      recovered: 1,
      failed: 0,
      skipped: 0,
      executionIds: ["wfr_crashed_clean"],
    });
    expect(compensatedLog).toEqual(["release:alloc_3"]);
    const cleanRun = await repo.findById("wfr_crashed_clean");
    expect(cleanRun?.status).toBe("compensated");
  });

  it("resumes interrupted workflows skipping already-completed steps and supports admin compensate endpoint", async () => {
    const calls: string[] = [];
    const s1 = createStep("step-1", async (v: string) => {
      calls.push(`invoke:s1:${v}`);
      return stepResponse(`r1:${v}`, `c1:${v}`);
    });
    const s2 = createStep("step-2", async (prev: string) => {
      calls.push(`invoke:s2:${prev}`);
      return stepResponse(`r2:${prev}`);
    });
    const resumeWf = createWorkflow(
      "resumableFlow",
      async (input: string, helper) => {
        const out1 = await helper.runStep(s1, input);
        return helper.runStep(s2, out1);
      },
      [s1, s2],
    );

    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    await repo.recordStart({ id: "wfr_resume_1", workflowName: "resumableFlow" });
    await repo.recordStepStart({
      id: "wfr_resume_1:0:step-1",
      executionId: "wfr_resume_1",
      stepName: "step-1",
      stepIndex: 0,
      inputSnapshot: "abc",
      attempt: 1,
    });
    await repo.recordStepComplete("wfr_resume_1:0:step-1", {
      outputSnapshot: "r1:abc",
      compensateInput: "c1:abc",
    });

    const engine = new WorkflowEngine(repo);
    const res = await engine.execute(resumeWf, "abc", {}, { resumeExecutionId: "wfr_resume_1" });
    expect(calls).toEqual(["invoke:s2:r1:abc"]);
    expect(res.output).toBe("r2:r1:abc");

    // Admin endpoint check for /admin/workflows/executions/:id/compensate
    const kernel = await createTestZayKernel(
      {},
      {
        silentNotifications: true,
        authMiddleware: async (c, next) => {
          c.set("principal", { id: "usr_admin", roles: ["super_admin"] });
          await next();
        },
      },
    );
    await getKernelInternals(kernel).workflowExecutionRepo.recordStart({
      id: "wfr_admin_1",
      workflowName: "completeCart",
    });
    const compRes = await kernel.app.request("/admin/workflows/executions/wfr_admin_1/compensate", {
      method: "POST",
    });
    expect(compRes.status).toBe(200);
    const { data: body } = (await compRes.json()) as {
      data: { execution: { status: string } };
    };
    expect(body.execution.status).toBe("compensated");
    await kernel.shutdown();
  });

  it("propagates critical checkpoint persistence failures and compensates the affected step", async () => {
    const dbClient = await createTestDbClient();
    const baseRepo = new PostgresWorkflowExecutionRepository(dbClient.db);
    const compensated: string[] = [];

    const failingRepo = Object.assign(Object.create(Object.getPrototypeOf(baseRepo)), baseRepo, {
      async recordStepComplete() {
        throw new Error("DB disk full");
      },
    });

    const engine = new WorkflowEngine(failingRepo);
    const s1 = createStep(
      "charge-card",
      async () => stepResponse("tx_1", "tx_1"),
      async (txId: string) => {
        compensated.push(`refund:${txId}`);
      },
    );
    const wf = createWorkflow("strictPersistFlow", async (_: null, h) => h.runStep(s1, null), [s1]);

    let caught: unknown;

    try {
      await engine.execute(wf, null);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(WorkflowExecutionError);
    expect((caught as WorkflowExecutionError).causeError).toBeInstanceOf(WorkflowPersistenceError);
    expect(compensated).toEqual(["refund:tx_1"]);
  });

  it("never reports durable success if final recordFinish fails", async () => {
    const dbClient = await createTestDbClient();
    const baseRepo = new PostgresWorkflowExecutionRepository(dbClient.db);
    let failNextFinish = true;

    const failingRepo = Object.assign(Object.create(Object.getPrototypeOf(baseRepo)), baseRepo, {
      async recordFinish(id: string, input: Parameters<typeof baseRepo.recordFinish>[1]) {
        if (failNextFinish && input.status === "completed") {
          failNextFinish = false;
          throw new Error("DB connection lost on finish");
        }

        return baseRepo.recordFinish(id, input);
      },
    });

    const engine = new WorkflowEngine(failingRepo);
    const s1 = createStep("ok-step", async () => stepResponse("done"));
    const wf = createWorkflow("finishFailFlow", async (_: null, h) => h.runStep(s1, null), [s1]);

    await expect(engine.execute(wf, null)).rejects.toThrow(/recordFinish:completed/);
  });

  it("fires AbortSignal on timeout, throws WorkflowStepTimeoutError, and does not retry timeouts by default", async () => {
    const engine = new WorkflowEngine();
    let attempts = 0;
    let signalAborted = false;

    const slowStep = createStep(
      "slow-gateway",
      async (_: null, ctx) => {
        attempts += 1;
        ctx.signal?.addEventListener("abort", () => {
          signalAborted = true;
        });
        await new Promise((r) => setTimeout(r, 80));

        return stepResponse("late");
      },
      undefined,
      { timeoutMs: 20, maxRetries: 2, retryDelayMs: 5 },
    );
    const wf = createWorkflow("timeoutFlow", async (_: null, h) => h.runStep(slowStep, null), [
      slowStep,
    ]);

    let caught: unknown;

    try {
      await engine.execute(wf, null);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(WorkflowExecutionError);
    const cause = (caught as WorkflowExecutionError).causeError;
    expect(cause).toBeInstanceOf(WorkflowStepTimeoutError);
    expect((cause as WorkflowStepTimeoutError).cancellationGuaranteed).toBe(false);
    expect(signalAborted).toBe(true);
    expect(attempts).toBe(1);
  });

  it("prevents double compensation under concurrent calls and retries comp_failed steps cleanly", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    let compCalls = 0;
    let shouldFailComp = true;

    const s1 = createStep(
      "reserve-stock",
      async () => stepResponse("res_1", "res_1"),
      async () => {
        compCalls += 1;
        await new Promise((r) => setTimeout(r, 25));

        if (shouldFailComp) {
          shouldFailComp = false;
          throw new Error("Transient inventory lock error");
        }
      },
    );
    const wf = createWorkflow("compRecoveryFlow", async (_: null, h) => h.runStep(s1, null), [s1]);

    await repo.recordStart({ id: "wfr_concurrent_1", workflowName: "compRecoveryFlow" });
    await repo.recordStepStart({
      id: "wfr_concurrent_1:0:reserve-stock",
      executionId: "wfr_concurrent_1",
      stepName: "reserve-stock",
      stepIndex: 0,
      inputSnapshot: null,
      attempt: 1,
    });
    await repo.recordStepComplete("wfr_concurrent_1:0:reserve-stock", {
      outputSnapshot: "res_1",
      compensateInput: "res_1",
    });

    const engine = new WorkflowEngine(repo);
    engine.registerWorkflow(wf);

    // Concurrent calls must only run compensation once
    await Promise.all([
      engine.compensateExecution("wfr_concurrent_1"),
      engine.compensateExecution("wfr_concurrent_1"),
    ]);
    expect(compCalls).toBe(1);

    const afterFirstFail = await repo.findById("wfr_concurrent_1");
    expect(afterFirstFail?.status).toBe("failed");
    expect(afterFirstFail?.steps?.[0]?.status).toBe("comp_failed");

    // Retrying compensation on a failed execution must recover the comp_failed step
    const recovered = await engine.compensateExecution("wfr_concurrent_1");
    expect(compCalls).toBe(2);
    expect(recovered?.status).toBe("compensated");
    expect(recovered?.steps?.[0]?.status).toBe("compensated");
  });

  it("rejects resuming a workflow when persisted version mismatches current version", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    await repo.recordStart({
      id: "wfr_ver_1",
      workflowName: "versionedFlow",
      metadata: { __workflowVersion: "1.0.0" },
    });

    const s1 = createStep("v-step", async () => stepResponse("ok"));
    const wfV2 = {
      ...createWorkflow("versionedFlow", async (_: null, h) => h.runStep(s1, null), [s1]),
      version: "2.0.0",
    };

    const engine = new WorkflowEngine(repo);
    await expect(
      engine.execute(wfV2, null, {}, { resumeExecutionId: "wfr_ver_1" }),
    ).rejects.toThrow(/version "1\.0\.0" does not match current version "2\.0\.0"/);
  });

  it("rejects resuming a workflow execution that is already completed", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    const engine = new WorkflowEngine(repo);

    const s1 = createStep("done-step", async () => stepResponse("ok"));
    const wf = createWorkflow("completedFlow", async (_: null, h) => h.runStep(s1, null), [s1]);

    const result = await engine.execute(wf, null);

    await expect(engine.execute(wf, null, {}, { resumeExecutionId: result.runId })).rejects.toThrow(
      /already in "completed" status/,
    );
  });

  it("refuses to hijack an actively executing workflow during compensateExecution", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    const engine = new WorkflowEngine(repo);

    let releaseStep!: () => void;
    let stepStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      stepStarted = resolve;
    });
    const gatePromise = new Promise<void>((resolve) => {
      releaseStep = resolve;
    });
    let compCalls = 0;
    let activeRunId = "";

    const slowStep = createStep(
      "live-step",
      async (_: null, ctx) => {
        activeRunId = ctx.runId;
        stepStarted();
        await gatePromise;
        return stepResponse("finished", "undo-live");
      },
      async () => {
        compCalls += 1;
      },
    );
    const wf = createWorkflow("liveFlow", async (_: null, h) => h.runStep(slowStep, null), [
      slowStep,
    ]);

    const executionPromise = engine.execute(wf, null);
    await startedPromise;

    const hijackAttempt = await engine.compensateExecution(activeRunId);
    expect(hijackAttempt?.status).toBe("running");
    expect(compCalls).toBe(0);

    releaseStep();
    const result = await executionPromise;
    expect(result.output).toBe("finished");
    expect(compCalls).toBe(0);

    const finalRun = await repo.findById(activeRunId);
    expect(finalRun?.status).toBe("completed");
  });
});
