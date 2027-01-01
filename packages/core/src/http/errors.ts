import type { WorkflowExecutionError } from "@zay/types";

export type ZayHttpStatus = 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 500 | 503;

export class ZayHttpError extends Error {
  constructor(
    public readonly status: ZayHttpStatus,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ZayHttpError";
  }
}

/**
 * Unwraps a `WorkflowExecutionError` into a clean HTTP error without exposing the
 * internal `Workflow "<name>" failed at step "<step>":` wrapper prefix to end users.
 */
export function toWorkflowHttpError(
  error: WorkflowExecutionError,
  fallbackCode: string,
): ZayHttpError {
  if (error.causeError instanceof ZayHttpError) {
    return error.causeError;
  }

  const causeMessage =
    error.causeError instanceof Error && error.causeError.message.trim().length > 0
      ? error.causeError.message
      : error.message;

  return new ZayHttpError(400, fallbackCode, causeMessage);
}
