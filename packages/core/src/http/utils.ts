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
import { type PaginationParams, WorkflowExecutionError, ZAY_ERROR_CODES } from "@zay/types";
import type { Context } from "hono";
import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import { zayLogger } from "#kernel/logger";
import { respond } from "./response/index.js";

export const MUTATING_METHODS: ReadonlySet<string> = new Set(["POST", "PUT", "PATCH", "DELETE"]);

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
        throw new ZayHttpError(400, ZAY_ERROR_CODES.INVALID_JSON, "Request body is empty");
      }
    } else {
      const contentType = c.req.header("content-type")?.toLowerCase() ?? "";
      const isJsonContentType =
        contentType.includes("application/json") || contentType.includes("+json");

      if (!isJsonContentType) {
        throw new ZayHttpError(
          415,
          ZAY_ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
          "Content-Type must be application/json",
        );
      }

      raw = JSON.parse(text);
    }
  } catch (err) {
    if (err instanceof ZayHttpError) {
      throw err;
    }

    throw new ZayHttpError(400, ZAY_ERROR_CODES.INVALID_JSON, "Malformed JSON request body");
  }

  return schema ? schema.parse(raw) : (raw as T);
}

export interface ParsePaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
}

export function parsePagination(
  c: Context,
  options: ParsePaginationOptions = {},
): PaginationParams {
  const defaultLimit = options.defaultLimit ?? 20;
  const maxLimit = options.maxLimit ?? 100;
  const q = c.req.query("q")?.trim() || undefined;
  const status = c.req.query("status")?.trim() || undefined;
  const sort = c.req.query("sort")?.trim() || undefined;
  const direction = c.req.query("direction") === "desc" ? "desc" : "asc";
  const rawLimit = Number(c.req.query("limit") ?? String(defaultLimit));
  const rawOffset = Number(c.req.query("offset") ?? "0");
  const limit = Number.isFinite(rawLimit)
    ? Math.min(maxLimit, Math.max(1, Math.floor(rawLimit)))
    : defaultLimit;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  return { q, status, sort, direction, limit, offset };
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses an ISO date (`YYYY-MM-DD`) or ISO timestamp query parameter into a `Date`.
 * Date-only values normalize to UTC start-of-day (`00:00:00.000Z`) or end-of-day
 * (`23:59:59.999Z`) depending on `boundary`. Returns `undefined` for empty or invalid values.
 */
export function parseDateQueryBoundary(
  raw: string | undefined,
  boundary: "start" | "end",
): Date | undefined {
  const trimmed = raw?.trim();

  if (!trimmed) {
    return undefined;
  }

  const normalized = DATE_ONLY_PATTERN.test(trimmed)
    ? `${trimmed}T${boundary === "end" ? "23:59:59.999" : "00:00:00.000"}Z`
    : trimmed;
  const parsed = new Date(normalized);

  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }

  return parsed;
}

export function parseDateRangeQuery(
  c: Context,
  prefix: "created" | "updated",
): { after?: Date; before?: Date } {
  return {
    after: parseDateQueryBoundary(c.req.query(`${prefix}_after`), "start"),
    before: parseDateQueryBoundary(c.req.query(`${prefix}_before`), "end"),
  };
}

export function matchesDateRange(
  value: string | Date | null | undefined,
  range: { after?: Date; before?: Date },
): boolean {
  if (!range.after && !range.before) {
    return true;
  }

  if (!value) {
    return false;
  }

  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();

  if (Number.isNaN(time)) {
    return false;
  }

  if (range.after && time < range.after.getTime()) {
    return false;
  }

  if (range.before && time > range.before.getTime()) {
    return false;
  }

  return true;
}

export type ListQueryValue = string | number | boolean | Date | null | undefined;

export type ListQuerySortFields<T> = Record<string, (item: T) => ListQueryValue>;

function compareListQueryValues(left: ListQueryValue, right: ListQueryValue): number {
  const leftEmpty = left === null || left === undefined || left === "";
  const rightEmpty = right === null || right === undefined || right === "";

  if (leftEmpty || rightEmpty) {
    if (leftEmpty && rightEmpty) {
      return 0;
    }

    return leftEmpty ? 1 : -1;
  }

  const leftValue = left instanceof Date ? left.getTime() : left;
  const rightValue = right instanceof Date ? right.getTime() : right;

  if (typeof leftValue === "number" && typeof rightValue === "number") {
    return leftValue - rightValue;
  }

  return String(leftValue).localeCompare(String(rightValue), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function applyListQuery<T>(
  items: readonly T[],
  params: Pick<PaginationParams, "q" | "sort" | "direction">,
  options: {
    searchText?: (item: T) => string;
    sortFields?: ListQuerySortFields<T>;
  } = {},
): T[] {
  let filtered = [...items];
  const query = params.q?.trim().toLowerCase();
  const searchText = options.searchText;

  if (query && searchText) {
    filtered = filtered.filter((item) => searchText(item).toLowerCase().includes(query));
  }

  const sortValue =
    params.sort && options.sortFields && Object.hasOwn(options.sortFields, params.sort)
      ? options.sortFields[params.sort]
      : undefined;

  if (!sortValue) {
    return filtered;
  }

  const direction = params.direction === "desc" ? -1 : 1;
  return filtered.sort((left, right) => {
    const leftValue = sortValue(left);
    const rightValue = sortValue(right);
    const comparison = compareListQueryValues(leftValue, rightValue);
    const leftEmpty = leftValue === null || leftValue === undefined || leftValue === "";
    const rightEmpty = rightValue === null || rightValue === undefined || rightValue === "";

    return leftEmpty || rightEmpty ? comparison : direction * comparison;
  });
}

export function applyPagination<T>(
  items: T[],
  params: PaginationParams,
  extractSearchText?: (item: T) => string,
  sortFields?: ListQuerySortFields<T>,
): { items: T[]; count: number; limit: number; offset: number } {
  const filtered = applyListQuery(items, params, {
    searchText: extractSearchText,
    sortFields,
  });
  const count = filtered.length;
  const page = filtered.slice(params.offset, params.offset + params.limit);

  return {
    items: page,
    count,
    limit: params.limit,
    offset: params.offset,
  };
}

/**
 * Unwraps a `WorkflowExecutionError` into a clean HTTP error without exposing the
 * internal `Workflow "<name>" failed at step "<step>":` wrapper prefix to end users.
 */
export function toWorkflowHttpError(
  err: WorkflowExecutionError,
  fallbackCode: string,
): ZayHttpError {
  if (err.causeError instanceof ZayHttpError) {
    return err.causeError;
  }

  const message =
    err.causeError instanceof Error && err.causeError.message.trim().length > 0
      ? err.causeError.message
      : err.message;

  return new ZayHttpError(400, fallbackCode, message);
}

export function handleKernelError(err: Error, c: Context): Response {
  const requestId = extractRequestId(c);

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
      code: ZAY_ERROR_CODES.CONFLICT,
      message: "A record with the same unique value already exists.",
    });
  }

  if (err instanceof ForeignKeyViolationError) {
    return respond.error(c, {
      status: 422,
      code: ZAY_ERROR_CODES.INVALID_REFERENCE,
      message: "A referenced record does not exist or is still in use.",
    });
  }

  if (err instanceof NotNullViolationError || err instanceof CheckConstraintViolationError) {
    return respond.error(c, {
      status: 400,
      code: ZAY_ERROR_CODES.VALIDATION_ERROR,
      message: "A required field is missing or failed a constraint check.",
    });
  }

  if (err instanceof SerializationFailureError) {
    return respond.error(c, {
      status: 409,
      code: ZAY_ERROR_CODES.SERIALIZATION_CONFLICT,
      message: "The operation conflicted with a concurrent transaction. Please retry.",
    });
  }

  if (err instanceof ConnectionError) {
    return respond.error(c, {
      status: 503,
      code: ZAY_ERROR_CODES.SERVICE_UNAVAILABLE,
      message: "Database service is temporarily unavailable.",
    });
  }

  if (err instanceof InsufficientInventoryError) {
    return respond.error(c, {
      status: 409,
      code: ZAY_ERROR_CODES.INSUFFICIENT_INVENTORY,
      message: err.message,
      details: {
        available: err.available,
        requested: err.requested,
      },
    });
  }

  if (err instanceof WorkflowExecutionError) {
    if (err.causeError instanceof ZayHttpError) {
      return respond.error(c, {
        status: err.causeError.status,
        code: err.causeError.code,
        message: err.causeError.message,
        details: err.causeError.details,
      });
    }

    if (err.causeError instanceof ZodError) {
      return respond.error(c, {
        status: 400,
        code: ZAY_ERROR_CODES.VALIDATION_ERROR,
        message: "Workflow input validation failed.",
        details: err.causeError.issues,
      });
    }

    if (err.causeError instanceof InsufficientInventoryError) {
      return respond.error(c, {
        status: 409,
        code: ZAY_ERROR_CODES.INSUFFICIENT_INVENTORY,
        message: err.causeError.message,
        details: { compensations: err.compensations },
      });
    }

    if (err.causeError instanceof ConnectionError) {
      return respond.error(c, {
        status: 503,
        code: ZAY_ERROR_CODES.SERVICE_UNAVAILABLE,
        message: "Service temporarily unavailable. Please retry.",
      });
    }

    zayLogger.error("[zay:http] Unhandled workflow error:", {
      requestId,
      failedStep: err.failedStep,
      cause: err.causeError,
    });

    return respond.error(c, {
      status: 500,
      code: ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR,
      message: "Workflow execution failed due to an internal error.",
    });
  }

  zayLogger.error("[zay:http] Unhandled error:", { requestId, err });

  return respond.error(c, {
    status: 500,
    code: ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR,
    message: "An unexpected error occurred.",
  });
}
