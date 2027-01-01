import { ZAY_ERROR_CODES } from "@zay/types";
import { getErrorMessage } from "@zay/utils";
import {
  applyAuthToRequest,
  captureAuthTokenFromResponse,
  resolveAuthRuntime,
} from "./auth-strategy.js";
import {
  createIdempotencyKey,
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_REPLAYED_HEADER,
} from "./idempotency.js";
import type {
  AuthScope,
  QueryParams,
  ResolvedAuthRuntime,
  TokenStorage,
  ZayIdempotencyConfig,
  ZayRequestOptions,
  ZayResponseMeta,
  ZaySDKConfig,
} from "./types.js";

export class ZayApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    details?: unknown;
    cause?: unknown;
  }) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ZayApiError";
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.details = options.details;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isIdempotencyConflict(): boolean {
    return (
      this.status === 409 &&
      (this.code === ZAY_ERROR_CODES.IDEMPOTENCY_CONFLICT ||
        this.code === ZAY_ERROR_CODES.IDEMPOTENCY_IN_PROGRESS ||
        this.code === ZAY_ERROR_CODES.IDEMPOTENCY_KEY_MISMATCH)
    );
  }
}

function extractResponsePayload(parsed: unknown): unknown {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return parsed;
  }

  if ("data" in parsed && Object.keys(parsed).length === 1) {
    return (parsed as { data: unknown }).data;
  }

  return parsed;
}

export function buildQueryString(params?: QueryParams): string {
  if (!params) {
    return "";
  }

  const qs = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }

    if (typeof value === "number" && !Number.isFinite(value)) {
      continue;
    }

    qs.set(key, String(value));
  }

  const queryString = qs.toString();

  return queryString ? `?${queryString}` : "";
}

function createAbortError(): Error {
  const error = new Error("Request was aborted");
  error.name = "AbortError";

  return error;
}

function assertNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw signal.reason ?? createAbortError();
  }
}

/**
 * Runs a request under one deadline. The returned promise rejects as soon as the timeout elapses
 * or `externalSignal` aborts, even if `operation` is waiting on something that ignores signals
 * (token storage, a custom `fetch`). Listeners and timers are released once it settles.
 */
async function runWithAbort<T>(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number | undefined,
  operation: (signal: AbortSignal | undefined) => Promise<T>,
): Promise<T> {
  const hasTimeout = typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0;

  if (!externalSignal && !hasTimeout) {
    return operation(undefined);
  }

  assertNotAborted(externalSignal);

  const timeoutController = hasTimeout ? new AbortController() : undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let onExternalAbort: (() => void) | undefined;

  try {
    return await new Promise<T>((resolve, reject) => {
      const abort = (reason: unknown) => {
        reject(reason);
        timeoutController?.abort(reason);
      };

      if (externalSignal) {
        onExternalAbort = () => abort(externalSignal.reason ?? createAbortError());
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }

      if (hasTimeout) {
        timeoutId = setTimeout(() => {
          abort(new Error(`Request timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }

      operation(timeoutController?.signal ?? externalSignal).then(resolve, reject);
    });
  } finally {
    clearTimeout(timeoutId);

    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH"]);

export class ZayHttpClient {
  readonly baseUrl: string;
  readonly authRuntime: ResolvedAuthRuntime;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly defaultHeaders: Record<string, string>;
  private readonly idempotencyConfig: ZayIdempotencyConfig;
  private readonly defaultTimeoutMs?: number;

  constructor(config: ZaySDKConfig) {
    this.baseUrl = config.baseUrl.trim().replace(/\/+$/, "");
    this.authRuntime = resolveAuthRuntime(config.auth, config.publishableKey);
    this.fetchImpl = config.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.defaultHeaders = { ...(config.headers ?? {}) };
    this.idempotencyConfig = config.idempotency ?? {};
    this.defaultTimeoutMs = config.timeoutMs;
  }

  /** Customer (Store) token store. */
  get tokenStorage(): TokenStorage {
    return this.authRuntime.tokenStorage;
  }

  /** Clears one bearer session. Defaults to the Store session. */
  async clearToken(scope: AuthScope = "store"): Promise<void> {
    await this.getTokenStorage(scope).setToken(null);
  }

  /** Replaces the token of one bearer session. Defaults to the Store session. */
  async setToken(token: string | null, scope: AuthScope = "store"): Promise<void> {
    await this.getTokenStorage(scope).setToken(token);
  }

  /** Reads the token of one bearer session. Defaults to the Store session. */
  async getToken(scope: AuthScope = "store"): Promise<string | null> {
    return this.getTokenStorage(scope).getToken();
  }

  async requestWithMeta<T>(
    method: string,
    path: string,
    body?: unknown,
    options: ZayRequestOptions = {},
  ): Promise<{ data: T; meta: ZayResponseMeta }> {
    return runWithAbort(options.signal, options.timeoutMs ?? this.defaultTimeoutMs, (signal) =>
      this.executeRequest<T>(method, path, body, options, signal),
    );
  }

  private getTokenStorage(scope: AuthScope): TokenStorage {
    return scope === "admin" ? this.authRuntime.adminTokenStorage : this.authRuntime.tokenStorage;
  }

  private buildRequestUrl(normalizedPath: string, query: ZayRequestOptions["query"]): string {
    const queryString = buildQueryString(query);

    if (!queryString) {
      return `${this.baseUrl}${normalizedPath}`;
    }

    const separator = normalizedPath.includes("?") ? `&${queryString.slice(1)}` : queryString;

    return `${this.baseUrl}${normalizedPath}${separator}`;
  }

  private buildRequestHeaders(
    upperMethod: string,
    body: unknown,
    isFormData: boolean,
    options: ZayRequestOptions,
  ): Headers {
    const headers = new Headers(this.defaultHeaders);

    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        headers.set(key, value);
      }
    }

    if (body !== undefined && !isFormData && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    if (MUTATING_METHODS.has(upperMethod)) {
      const explicitKey = options.idempotencyKey?.trim();

      if (explicitKey) {
        headers.set(IDEMPOTENCY_HEADER, explicitKey);
      } else if (this.idempotencyConfig.autoGenerate && !headers.has(IDEMPOTENCY_HEADER)) {
        headers.set(IDEMPOTENCY_HEADER, createIdempotencyKey(this.idempotencyConfig.keyPrefix));
      }
    }

    return headers;
  }

  private async toApiError(
    response: Response,
    requestId: string | undefined,
  ): Promise<ZayApiError> {
    const rawError: unknown = await response.json().catch(() => undefined);
    const errorBody = (
      rawError && typeof rawError === "object" && !Array.isArray(rawError) ? rawError : {}
    ) as {
      error?:
        | string
        | {
            code?: string;
            message?: string;
            details?: unknown;
            request_id?: string;
          };
      code?: string;
      message?: string;
      requestId?: string;
      request_id?: string;
      details?: unknown;
    };
    const nestedError =
      typeof errorBody.error === "object" && errorBody.error !== null ? errorBody.error : undefined;
    const stringError = typeof errorBody.error === "string" ? errorBody.error : undefined;
    const code = nestedError?.code ?? stringError ?? errorBody.code ?? `HTTP_${response.status}`;
    const message =
      nestedError?.message ??
      errorBody.message ??
      stringError ??
      getErrorMessage(errorBody, response.statusText || `Request failed (${response.status})`);

    return new ZayApiError({
      status: response.status,
      code,
      message,
      requestId:
        nestedError?.request_id ?? errorBody.requestId ?? errorBody.request_id ?? requestId,
      details: nestedError?.details ?? errorBody.details,
    });
  }

  private async executeRequest<T>(
    method: string,
    path: string,
    body: unknown,
    options: ZayRequestOptions,
    signal: AbortSignal | undefined,
  ): Promise<{ data: T; meta: ZayResponseMeta }> {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const url = this.buildRequestUrl(normalizedPath, options.query);
    const upperMethod = method.toUpperCase();
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    const headers = this.buildRequestHeaders(upperMethod, body, isFormData, options);

    const { credentials } = await applyAuthToRequest(normalizedPath, headers, this.authRuntime);

    // A slow token store must not let an already cancelled request reach the server.
    assertNotAborted(signal);

    let requestBody: BodyInit | undefined;

    if (body !== undefined) {
      requestBody = body instanceof FormData ? body : JSON.stringify(body);
    }

    const init: RequestInit = {
      method: upperMethod,
      headers,
      signal,
      ...(options.cache ? { cache: options.cache } : {}),
      ...(credentials ? { credentials } : {}),
      ...(requestBody !== undefined ? { body: requestBody } : {}),
    };

    const response = await this.fetchImpl(url, init);
    const requestId = response.headers.get("X-Request-Id") ?? undefined;
    const replayed = response.headers.get(IDEMPOTENCY_REPLAYED_HEADER) === "true";

    if (!response.ok) {
      throw await this.toApiError(response, requestId);
    }

    // A cancelled sign-in must not store its token later.
    assertNotAborted(signal);
    await captureAuthTokenFromResponse(response, this.authRuntime, normalizedPath);

    const meta: ZayResponseMeta = {
      status: response.status,
      headers: response.headers,
      replayed,
      requestId,
    };

    if (response.status === 204) {
      return { data: undefined as T, meta };
    }

    const text = await response.text();
    let parsed: unknown;

    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        throw new ZayApiError({
          status: response.status,
          code: "INVALID_JSON_RESPONSE",
          message: `Expected JSON response from ${method} ${path}, received invalid JSON.`,
          requestId,
          details: err instanceof Error ? err.message : undefined,
          cause: err,
        });
      }
    }

    const extractedPayload = extractResponsePayload(parsed);

    return { data: extractedPayload as T, meta };
  }

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: ZayRequestOptions,
  ): Promise<T> {
    const { data } = await this.requestWithMeta<T>(method, path, body, options);
    return data;
  }

  /**
   * Executes a request and validates the extracted response payload at runtime
   * against any Zod-compatible `{ parse(data: unknown): T }` schema.
   */
  async requestValidated<T>(
    method: string,
    path: string,
    schema: { parse(data: unknown): T },
    body?: unknown,
    options?: ZayRequestOptions,
  ): Promise<T> {
    const raw = await this.request<unknown>(method, path, body, options);
    return schema.parse(raw);
  }

  get<T>(path: string, options?: ZayRequestOptions): Promise<T> {
    return this.request<T>("GET", path, undefined, options);
  }

  post<T>(path: string, body?: unknown, options?: ZayRequestOptions): Promise<T> {
    return this.request<T>("POST", path, body, options);
  }

  put<T>(path: string, body?: unknown, options?: ZayRequestOptions): Promise<T> {
    return this.request<T>("PUT", path, body, options);
  }

  patch<T>(path: string, body?: unknown, options?: ZayRequestOptions): Promise<T> {
    return this.request<T>("PATCH", path, body, options);
  }

  delete<T>(path: string, options?: ZayRequestOptions): Promise<T> {
    return this.request<T>("DELETE", path, undefined, options);
  }
}
