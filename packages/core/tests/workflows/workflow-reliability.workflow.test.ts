import { PostgresWorkflowExecutionRepository } from "@zay/db/internal";
import { WorkflowExecutionError, WorkflowStepTimeoutError } from "@zay/types";
import { describe, expect, it } from "vitest";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";
import { WorkflowEngine } from "#workflow/engine";
import { createTestDbClient } from "../helpers/test-db.js";

describe("Workflow Reliability (Late-Timeout Compensation & Crash Recovery)", () => {
  it("compensates a late-settling side effect when a timed-out step ignores AbortSignal", async () => {
    const compensatedCharges: string[] = [];

    const slowPaymentStep = createStep(
      "charge-gateway",
      async (input: { chargeId: string }) => {
        // Simulates an external gateway call that does not abort in time and finishes after timeout
        await new Promise((resolve) => setTimeout(resolve, 60));
        return stepResponse({ chargeId: input.chargeId }, { chargeId: input.chargeId });
      },
      async (compInput) => {
        compensatedCharges.push(compInput.chargeId);
      },
      { timeoutMs: 20 },
    );

    const wf = createWorkflow("late-timeout-demo", async (input: { chargeId: string }, helper) => {
      return await helper.runStep(slowPaymentStep, input);
    });

    const engine = new WorkflowEngine();
    await expect(engine.execute(wf, { chargeId: "chg_late_1" })).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof WorkflowExecutionError && err.causeError instanceof WorkflowStepTimeoutError,
    );

    // Wait for the late-settling promise to finish and trigger automatic compensation
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(compensatedCharges).toEqual(["chg_late_1"]);
  });

  it("recovers crashed PostgreSQL workflow runs and skips incompatible workflow versions", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresWorkflowExecutionRepository(dbClient.db);
    const engine = new WorkflowEngine(repo);

    const compensated: string[] = [];
    const reserveStep = createStep(
      "reserve-stock",
      async (input: { sku: string }) => stepResponse({ reserved: true }, { sku: input.sku }),
      async (compInput) => {
        compensated.push(compInput.sku);
      },
    );

    const wfV2 = {
      ...createWorkflow(
        "crash-recovery-wf",
        async (input: { sku: string }, helper) => helper.runStep(reserveStep, input),
        [reserveStep],
      ),
      version: "2.0.0",
    };
    engine.registerWorkflow(wfV2);

    // 1. Seed a crashed v2.0.0 run (compatible -> should recover & compensate)
    await repo.recordStart({
      id: "wfr_crashed_v2",
      workflowName: "crash-recovery-wf",
      metadata: { __workflowVersion: "2.0.0" },
    });
    await repo.recordStepStart({
      id: "wfr_crashed_v2:0:reserve-stock",
      executionId: "wfr_crashed_v2",
      stepName: "reserve-stock",
      stepIndex: 0,
      inputSnapshot: { sku: "SKU-V2" },
      attempt: 1,
    });
    await repo.recordStepComplete("wfr_crashed_v2:0:reserve-stock", {
      outputSnapshot: { reserved: true },
      compensateInput: { sku: "SKU-V2" },
    });

    // 2. Seed a crashed v1.0.0 run (incompatible with registered v2.0.0 -> should skip)
    await repo.recordStart({
      id: "wfr_crashed_v1",
      workflowName: "crash-recovery-wf",
      metadata: { __workflowVersion: "1.0.0" },
    });

    expect((await repo.listAll()).map((execution) => execution.id)).toEqual(
      expect.arrayContaining(["wfr_crashed_v1", "wfr_crashed_v2"]),
    );

    const summary = await engine.recoverStaleRuns(0);
    expect(summary.recovered).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(compensated).toEqual(["SKU-V2"]);

    // 3. Re-running recovery is idempotent (must not double-compensate)
    const secondSummary = await engine.recoverStaleRuns(0);
    expect(secondSummary.recovered).toBe(0);
    expect(compensated).toEqual(["SKU-V2"]);
  });
});
