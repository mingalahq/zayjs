import { ConnectionError, InsufficientInventoryError } from "@zay/db";
import { type WorkflowExecutionError, ZAY_ERROR_CODES } from "@zay/types";

export type ZayHttpStatus = 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 500 | 503;

export interface ZayHttpErrorOptions {
  code?: string;
  details?: unknown;
  cause?: unknown;
}

export class ZayHttpError extends Error {
  constructor(
    public readonly status: ZayHttpStatus,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    options?: { cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
  }
}

export class BadRequestError extends ZayHttpError {
  constructor(message: string, options: ZayHttpErrorOptions = {}) {
    super(400, options.code ?? ZAY_ERROR_CODES.BAD_REQUEST, message, options.details, {
      cause: options.cause,
    });
  }
}

export class ValidationError extends ZayHttpError {
  constructor(message: string, options: ZayHttpErrorOptions = {}) {
    super(400, options.code ?? ZAY_ERROR_CODES.VALIDATION_ERROR, message, options.details, {
      cause: options.cause,
    });
  }
}

export class UnauthorizedError extends ZayHttpError {
  constructor(message = "Authentication is required.", options: ZayHttpErrorOptions = {}) {
    super(401, options.code ?? ZAY_ERROR_CODES.UNAUTHORIZED, message, options.details, {
      cause: options.cause,
    });
  }
}

export class ForbiddenError extends ZayHttpError {
  constructor(
    message = "You do not have permission to perform this action.",
    options: ZayHttpErrorOptions = {},
  ) {
    super(403, options.code ?? ZAY_ERROR_CODES.FORBIDDEN, message, options.details, {
      cause: options.cause,
    });
  }
}

export class NotFoundError extends ZayHttpError {
  constructor(message: string, options: ZayHttpErrorOptions = {}) {
    super(404, options.code ?? ZAY_ERROR_CODES.NOT_FOUND, message, options.details, {
      cause: options.cause,
    });
  }
}

export class ConflictError extends ZayHttpError {
  constructor(message: string, options: ZayHttpErrorOptions = {}) {
    super(409, options.code ?? ZAY_ERROR_CODES.CONFLICT, message, options.details, {
      cause: options.cause,
    });
  }
}

export class ServiceUnavailableError extends ZayHttpError {
  constructor(
    message = "Service temporarily unavailable. Please retry.",
    options: ZayHttpErrorOptions = {},
  ) {
    super(503, options.code ?? ZAY_ERROR_CODES.SERVICE_UNAVAILABLE, message, options.details, {
      cause: options.cause,
    });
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

  if (error.causeError instanceof InsufficientInventoryError) {
    return new ConflictError(error.causeError.message, {
      code: ZAY_ERROR_CODES.INSUFFICIENT_INVENTORY,
      details: { compensations: error.compensations },
      cause: error.causeError,
    });
  }

  if (error.causeError instanceof ConnectionError) {
    return new ServiceUnavailableError("Service temporarily unavailable. Please retry.", {
      cause: error.causeError,
    });
  }

  const causeMessage =
    error.causeError instanceof Error && error.causeError.message.trim().length > 0
      ? error.causeError.message
      : error.message;

  return new BadRequestError(causeMessage, {
    code: fallbackCode,
    cause: error.causeError ?? error,
  });
}
