import { ZAY_ERROR_CODES } from "@zay/types";
import { isInternalErrorMessage } from "@zay/utils";
import { ZodError } from "zod";
import type {
  ApiErrorBody,
  ApiPaginationMetadata,
  HttpErrorStatus,
  ListMetadataInput,
  RespondErrorInput,
  ResponseContextLike,
} from "./response-types.js";

const VALID_ERROR_STATUSES = new Set<number>([
  400, 401, 403, 404, 405, 406, 408, 409, 410, 413, 415, 422, 429, 500, 501, 502, 503, 504,
]);

const KNOWN_ERROR_CODES = new Set<string>(Object.values(ZAY_ERROR_CODES));

function toHttpErrorStatus(value: unknown, fallback: HttpErrorStatus = 500): HttpErrorStatus {
  if (typeof value === "number" && VALID_ERROR_STATUSES.has(value)) {
    return value as HttpErrorStatus;
  }

  return fallback;
}

/**
 * Extracts `requestId` attached by `createRequestContextMiddleware` on the Hono context.
 */
export function extractRequestId(c: ResponseContextLike): string | undefined {
  if (typeof c.get !== "function") {
    return undefined;
  }

  const value = (c.get as (key: string) => unknown)("requestId");

  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * Normalizes pagination metadata (`count`, `limit`, `offset`) for list envelopes.
 * Fractions round down, but a positive `limit` is never reported as less than 1. A zero, negative,
 * or non-finite `limit` falls back to the item count (at least 20).
 */
export function buildPaginationMetadata(
  itemCount: number,
  input?: ListMetadataInput,
): ApiPaginationMetadata {
  const count =
    typeof input?.count === "number" && Number.isFinite(input.count) && input.count >= 0
      ? Math.floor(input.count)
      : itemCount;
  const limit =
    typeof input?.limit === "number" && Number.isFinite(input.limit) && input.limit > 0
      ? Math.max(1, Math.floor(input.limit))
      : Math.max(itemCount, 20);
  const offset =
    typeof input?.offset === "number" && Number.isFinite(input.offset) && input.offset >= 0
      ? Math.floor(input.offset)
      : 0;

  return { count, limit, offset };
}

function isRespondErrorInput(value: unknown): value is RespondErrorInput {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Error) &&
    "code" in value &&
    "message" in value &&
    typeof (value as { code?: unknown }).code === "string" &&
    typeof (value as { message?: unknown }).message === "string"
  );
}

function attachRequestId(body: ApiErrorBody, requestId?: string): ApiErrorBody {
  return requestId ? { ...body, request_id: requestId } : body;
}

function normalizeRespondErrorInput(
  error: RespondErrorInput,
  requestId?: string,
  statusOverride?: HttpErrorStatus,
): { status: HttpErrorStatus; body: ApiErrorBody } {
  const status = statusOverride ?? toHttpErrorStatus(error.status, 400);
  const isRedacted = status >= 500 || isInternalErrorMessage(error.message);
  const safeMessage = isRedacted ? "An unexpected error occurred." : error.message;
  const safeCode =
    status >= 500 && !KNOWN_ERROR_CODES.has(error.code)
      ? ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR
      : error.code;

  return {
    status,
    body: attachRequestId(
      {
        code: safeCode,
        message: safeMessage,
        details: isRedacted ? null : (error.details ?? null),
      },
      requestId,
    ),
  };
}

function normalizeThrownError(
  error: Error,
  requestId?: string,
  statusOverride?: HttpErrorStatus,
): { status: HttpErrorStatus; body: ApiErrorBody } {
  const structured = error as Error & {
    status?: unknown;
    code?: unknown;
    details?: unknown;
  };
  const status = statusOverride ?? toHttpErrorStatus(structured.status, 500);
  const rawCode =
    typeof structured.code === "string" && structured.code.length > 0 ? structured.code : undefined;
  let code: string;

  if (status >= 500) {
    code =
      rawCode && KNOWN_ERROR_CODES.has(rawCode) ? rawCode : ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR;
  } else {
    code = rawCode ?? ZAY_ERROR_CODES.BAD_REQUEST;
  }

  const isRedacted = status >= 500 || !error.message || isInternalErrorMessage(error.message);
  const safeMessage = isRedacted ? "An unexpected error occurred." : error.message;

  return {
    status,
    body: attachRequestId(
      {
        code,
        message: safeMessage,
        details: isRedacted ? null : (structured.details ?? null),
      },
      requestId,
    ),
  };
}

/**
 * Normalizes a structured error input, `ZodError`, `ZayHttpError`-like error, or
 * unknown thrown exception into a safe `{ status, body }` tuple without exposing
 * SQL errors, stack traces, or internal paths.
 */
export function normalizeErrorResponse(
  error: RespondErrorInput | unknown,
  requestId?: string,
  statusOverride?: HttpErrorStatus,
): { status: HttpErrorStatus; body: ApiErrorBody } {
  if (isRespondErrorInput(error)) {
    return normalizeRespondErrorInput(error, requestId, statusOverride);
  }

  if (error instanceof ZodError) {
    return {
      status: statusOverride ?? 400,
      body: attachRequestId(
        {
          code: ZAY_ERROR_CODES.VALIDATION_ERROR,
          message: "Request validation failed.",
          details: error.issues,
        },
        requestId,
      ),
    };
  }

  if (error instanceof Error) {
    return normalizeThrownError(error, requestId, statusOverride);
  }

  return {
    status: statusOverride ?? 500,
    body: attachRequestId(
      {
        code: ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR,
        message: "An unexpected error occurred.",
        details: null,
      },
      requestId,
    ),
  };
}
