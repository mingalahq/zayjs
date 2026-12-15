import type {
  AnyWorkflowStep,
  StepContext,
  StepResponse,
  WorkflowDefinition,
  WorkflowRunHelper,
  WorkflowStep,
  WorkflowStepOptions,
} from "@zay/types";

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

export function isStepResponse<TOutput, TCompensate>(
  value: StepResponse<TOutput, TCompensate> | TOutput,
): value is StepResponse<TOutput, TCompensate> {
  return (
    typeof value === "object" &&
    value !== null &&
    "__brand" in value &&
    (value as { __brand?: unknown }).__brand === "ZayStepResponse"
  );
}

export function unwrapStepResult<TOutput, TCompensate>(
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
