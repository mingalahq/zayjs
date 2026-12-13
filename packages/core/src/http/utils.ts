import {
  CheckConstraintViolationError,
  ConnectionError,
  ForeignKeyViolationError,
  InsufficientInventoryError,
  NotNullViolationError,
  SerializationFailureError,
  UniqueConstraintViolationError,
} from "@zay/db";
import { type PaginationParams, WorkflowExecutionError, ZAY_ERROR_CODES } from "@zay/types";
import type { Context } from "hono";
import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import { defaultLogger } from "#kernel/logger";
import { respond } from "./response/index.js";

export type ZayHttpStatus = 400 | 401 | 403 | 404 | 409 | 410 | 413 | 422 | 429 | 500 | 503;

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

export async function parseJsonBody<T = Record<string, unknown>>(
  c: Context,
  schema?: ZodType<T, ZodTypeDef, unknown>,
  options?: { allowEmpty?: boolean },
): Promise<T> {
  let raw: unknown;

  try {
    const text = await c.req.text();

    if (!text.trim()) {
      if (options?.allowEmpty) {
        raw = {};
      } else {
        throw new ZayHttpError(400, "INVALID_JSON", "Request body is empty");
      }
    } else {
      raw = JSON.parse(text);
    }
  } catch (err) {
    if (err instanceof ZayHttpError) {
      throw err;
    }

    throw new ZayHttpError(400, "INVALID_JSON", "Malformed JSON request body");
  }

  return schema ? schema.parse(raw) : (raw as T);
}

export function parsePagination(c: Context): PaginationParams {
  const q = c.req.query("q")?.trim() || undefined;
  const status = c.req.query("status")?.trim() || undefined;
  const rawLimit = Number(c.req.query("limit") ?? "20");
  const rawOffset = Number(c.req.query("offset") ?? "0");
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  return { q, status, limit, offset };
}

export function applyPagination<T>(
  items: T[],
  params: PaginationParams,
  extractSearchText?: (item: T) => string,
): { items: T[]; count: number; limit: number; offset: number } {
  let filtered = items;

  if (params.q && extractSearchText) {
    const needle = params.q.toLowerCase();
    filtered = filtered.filter((item) => extractSearchText(item).toLowerCase().includes(needle));
  }

  const count = filtered.length;
  const page = filtered.slice(params.offset, params.offset + params.limit);

  return {
    items: page,
    count,
    limit: params.limit,
    offset: params.offset,
  };
}

function getRequestId(c: Context): string | undefined {
  try {
    const val = (c as { get: (k: string) => unknown }).get("requestId");
    return typeof val === "string" ? val : undefined;
  } catch {
    return undefined;
  }
}

export function handleKernelError(err: Error, c: Context): Response {
  const requestId = getRequestId(c);

  if (err instanceof ZayHttpError) {
    return respond.error(c, {
      status: err.status,
      code: err.code,
      message: err.message,
      details: err.details,
    });
  }

  if (err instanceof ZodError) {
    return respond.error(c, err);
  }

  if (err instanceof UniqueConstraintViolationError) {
    return respond.error(c, {
      status: 409,
      code: "CONFLICT",
      message: "A record with the same unique value already exists.",
    });
  }

  if (err instanceof ForeignKeyViolationError) {
    return respond.error(c, {
      status: 422,
      code: "INVALID_REFERENCE",
      message: "A referenced record does not exist or is still in use.",
    });
  }

  if (err instanceof NotNullViolationError || err instanceof CheckConstraintViolationError) {
    return respond.error(c, {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "A required field is missing or failed a constraint check.",
    });
  }

  if (err instanceof SerializationFailureError) {
    return respond.error(c, {
      status: 409,
      code: "SERIALIZATION_CONFLICT",
      message: "The operation conflicted with a concurrent transaction. Please retry.",
    });
  }

  if (err instanceof ConnectionError) {
    return respond.error(c, {
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Database service is temporarily unavailable.",
    });
  }

  if (err instanceof InsufficientInventoryError) {
    return respond.error(c, {
      status: 409,
      code: "INSUFFICIENT_INVENTORY",
      message: err.message,
      details: {
        available: err.available,
        requested: err.requested,
      },
    });
  }

  if (err instanceof WorkflowExecutionError) {
    if (err.causeError instanceof ZodError) {
      return respond.error(c, {
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Workflow input validation failed.",
        details: err.causeError.issues,
      });
    }

    if (err.causeError instanceof InsufficientInventoryError) {
      return respond.error(c, {
        status: 409,
        code: "INSUFFICIENT_INVENTORY",
        message: err.causeError.message,
        details: { compensations: err.compensations },
      });
    }

    return respond.error(c, {
      status: 400,
      code: "WORKFLOW_ERROR",
      message: err.message,
      details: {
        failedStep: err.failedStep,
        compensations: err.compensations,
      },
    });
  }

  defaultLogger.error("[zay:http] Unhandled error:", { requestId, err });

  return respond.error(c, {
    status: 500,
    code: ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR,
    message: "An unexpected error occurred.",
  });
}
