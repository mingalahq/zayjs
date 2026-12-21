import {
  buildPaginationMetadata,
  extractRequestId,
  normalizeErrorResponse,
} from "./response-helpers.js";
import type {
  ApiErrorResponse,
  ApiListResponse,
  ApiSuccessResponse,
  HttpErrorStatus,
  ListMetadataInput,
  RespondErrorInput,
  ResponseContextLike,
} from "./response-types.js";

function sendJson(c: ResponseContextLike, payload: unknown, status: number): Response {
  return (c.json as (data: unknown, status?: number) => Response)(payload, status);
}

function sendEmpty(c: ResponseContextLike, status: number): Response {
  return (c.body as (data: null, status?: number) => Response)(null, status);
}

/**
 * Centralized, typed HTTP response helpers for ZayJS core routes, official plugins,
 * and custom business modules.
 *
 * Standard envelopes:
 * - Success (`200`, `201`, `202`): `{ data: T }`
 * - List (`200`): `{ data: T[], metadata: { count, limit, offset } }`
 * - No Content (`204`): empty body
 * - Error (`4xx` / `5xx`): `{ error: { code, message, details, request_id? } }`
 */
export const respond = {
  /** 200 OK with `{ data }` envelope. */
  ok<T>(c: ResponseContextLike, data: T): Response {
    const payload: ApiSuccessResponse<T> = { data };
    return sendJson(c, payload, 200);
  },

  /** 201 Created with `{ data }` envelope. */
  created<T>(c: ResponseContextLike, data: T): Response {
    const payload: ApiSuccessResponse<T> = { data };
    return sendJson(c, payload, 201);
  },

  /** 202 Accepted with `{ data }` envelope. */
  accepted<T>(c: ResponseContextLike, data: T): Response {
    const payload: ApiSuccessResponse<T> = { data };
    return sendJson(c, payload, 202);
  },

  /** 204 No Content with an empty body. */
  noContent(c: ResponseContextLike): Response {
    return sendEmpty(c, 204);
  },

  /** 200 OK paginated list with `{ data, metadata: { count, limit, offset } }`. */
  list<T>(c: ResponseContextLike, items: T[], metadata?: ListMetadataInput): Response {
    const payload: ApiListResponse<T> = {
      data: items,
      metadata: buildPaginationMetadata(items.length, metadata),
    };

    return sendJson(c, payload, 200);
  },

  /**
   * 4xx / 5xx error response with `{ error: { code, message, details, request_id? } }`.
   * Automatically attaches `request_id` from request-context middleware and redacts
   * raw SQL errors, stack traces, or internal paths.
   */
  error(
    c: ResponseContextLike,
    error: RespondErrorInput | unknown,
    statusOverride?: HttpErrorStatus,
  ): Response {
    const requestId = extractRequestId(c);
    const { status, body } = normalizeErrorResponse(error, requestId, statusOverride);
    const payload: ApiErrorResponse = { error: body };

    return sendJson(c, payload, status);
  },
} as const;
