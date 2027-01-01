import {
  CheckConstraintViolationError,
  ConnectionError,
  ForeignKeyViolationError,
  InsufficientInventoryError,
  NotNullViolationError,
  SerializationFailureError,
  UniqueConstraintViolationError,
} from "@zay/db";
import { extractRequestId } from "@zay/module-sdk";
import { WorkflowExecutionError, ZAY_ERROR_CODES } from "@zay/types";
import type { Context } from "hono";
import { ZodError } from "zod";
import { zayLogger } from "#kernel/logger";
import { ZayHttpError } from "./errors.js";
import { respond } from "./response/index.js";

function handleWorkflowError(error: WorkflowExecutionError, context: Context): Response {
  const requestId = extractRequestId(context);

  if (error.causeError instanceof ZayHttpError) {
    return respond.error(context, {
      status: error.causeError.status,
      code: error.causeError.code,
      message: error.causeError.message,
      details: error.causeError.details,
    });
  }

  if (error.causeError instanceof ZodError) {
    return respond.error(context, {
      status: 400,
      code: ZAY_ERROR_CODES.VALIDATION_ERROR,
      message: "Workflow input validation failed.",
      details: error.causeError.issues,
    });
  }

  if (error.causeError instanceof InsufficientInventoryError) {
    return respond.error(context, {
      status: 409,
      code: ZAY_ERROR_CODES.INSUFFICIENT_INVENTORY,
      message: error.causeError.message,
      details: { compensations: error.compensations },
    });
  }

  if (error.causeError instanceof ConnectionError) {
    return respond.error(context, {
      status: 503,
      code: ZAY_ERROR_CODES.SERVICE_UNAVAILABLE,
      message: "Service temporarily unavailable. Please retry.",
    });
  }

  zayLogger.error("[Http] Failed to execute workflow", {
    requestId,
    workflowName: error.workflowName,
    failedStep: error.failedStep,
    error: error.causeError ?? error,
  });

  return respond.error(context, {
    status: 500,
    code: ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR,
    message: "Workflow execution failed due to an internal error.",
  });
}

export function handleKernelError(error: Error, context: Context): Response {
  if (error instanceof ZayHttpError) {
    return respond.error(context, {
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details,
    });
  }

  if (error instanceof ZodError) {
    return respond.error(context, error);
  }

  if (error instanceof UniqueConstraintViolationError) {
    return respond.error(context, {
      status: 409,
      code: ZAY_ERROR_CODES.CONFLICT,
      message: "A record with the same unique value already exists.",
    });
  }

  if (error instanceof ForeignKeyViolationError) {
    return respond.error(context, {
      status: 422,
      code: ZAY_ERROR_CODES.INVALID_REFERENCE,
      message: "A referenced record does not exist or is still in use.",
    });
  }

  if (error instanceof NotNullViolationError || error instanceof CheckConstraintViolationError) {
    return respond.error(context, {
      status: 400,
      code: ZAY_ERROR_CODES.VALIDATION_ERROR,
      message: "A required field is missing or failed a constraint check.",
    });
  }

  if (error instanceof SerializationFailureError) {
    return respond.error(context, {
      status: 409,
      code: ZAY_ERROR_CODES.SERIALIZATION_CONFLICT,
      message: "The operation conflicted with a concurrent transaction. Please retry.",
    });
  }

  if (error instanceof InsufficientInventoryError) {
    return respond.error(context, {
      status: 409,
      code: ZAY_ERROR_CODES.INSUFFICIENT_INVENTORY,
      message: error.message,
      details: {
        available: error.available,
        requested: error.requested,
      },
    });
  }

  if (error instanceof ConnectionError) {
    return respond.error(context, {
      status: 503,
      code: ZAY_ERROR_CODES.SERVICE_UNAVAILABLE,
      message: "Service temporarily unavailable. Please retry.",
    });
  }

  if (error instanceof WorkflowExecutionError) {
    return handleWorkflowError(error, context);
  }

  const requestId = extractRequestId(context);
  zayLogger.error("[Http] Failed to handle request", { requestId, error });

  return respond.error(context, {
    status: 500,
    code: ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR,
    message: "Internal server error",
  });
}
