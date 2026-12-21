/**
 * Typed HTTP response contracts for ZayJS APIs, plugins, and custom modules.
 */

export type HttpSuccessStatus = 200 | 201 | 202;

export type HttpErrorStatus =
  | 400
  | 401
  | 403
  | 404
  | 405
  | 406
  | 408
  | 409
  | 410
  | 413
  | 415
  | 422
  | 429
  | 500
  | 501
  | 502
  | 503
  | 504;

/**
 * Minimal structural subset of Hono's `Context` required by `respond.*`.
 * Allows `@zay/module-sdk` to stay decoupled from `hono` while accepting any
 * `Hono` `Context` directly without casts.
 */
export interface ResponseContextLike {
  json: (data: unknown, status?: never) => Response;
  body: (data: null, status?: never) => Response;
  get?: (key: never) => unknown;
}

export interface ApiSuccessResponse<T> {
  data: T;
}

export interface ApiPaginationMetadata {
  count: number;
  limit: number;
  offset: number;
}

export interface ApiListResponse<T> {
  data: T[];
  metadata: ApiPaginationMetadata;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
  request_id?: string;
}

export interface ApiErrorResponse {
  error: ApiErrorBody;
}

export interface RespondErrorInput {
  status?: HttpErrorStatus;
  code: string;
  message: string;
  details?: unknown;
}

export interface ListMetadataInput {
  count?: number;
  limit?: number;
  offset?: number;
}
