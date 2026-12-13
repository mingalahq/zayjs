import { ZAY_ERROR_CODES } from "@zay/types";
import { getErrorMessage } from "@zay/utils";
import {
  type AuthStrategyConfig,
  applyAuthToRequest,
  captureAuthTokenFromResponse,
  type ResolvedAuthRuntime,
  resolveAuthRuntime,
  type TokenStorage,
} from "./auth-strategy.js";
import {
  createIdempotencyKey,
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_REPLAYED_HEADER,
} from "./idempotency.js";

export type QueryParamValue = string | number | boolean | undefined | null;
export type QueryParams = Record<string, QueryParamValue>;

export interface ZayRequestOptions {
  headers?: Record<string, string>;
  query?: QueryParams;
  signal?: AbortSignal;
  /** Optional per-request timeout in milliseconds. */
  timeoutMs?: number;
  cache?: RequestCache;
  /** Supplies an `Idempotency-Key` header on mutating requests. */
  idempotencyKey?: string;
}

export interface ZayIdempotencyConfig {
  /** Automatically attach a generated `Idempotency-Key` on POST/PUT/PATCH when none is provided. */
  autoGenerate?: boolean;
  /** Optional prefix for generated keys (e.g. `"zay_"`). */
  keyPrefix?: string;
}

export interface ZaySDKConfig {
  /** Base URL of the ZayJS server (e.g. `http://localhost:9000` or `https://api.example.com`). */
  baseUrl: string;
  /** Authentication strategy (`cookie` for web, `bearer` for React Native, `api-key` for S2S scripts). */
  auth?: AuthStrategyConfig;
  /** Optional Storefront publishable key (`pk_zay_*`) automatically sent on `/store/*` routes. */
  publishableKey?: string;
  /** Custom `fetch` implementation (defaults to `globalThis.fetch`). */
  fetch?: typeof globalThis.fetch;
  /** Default headers merged into every request. */
  headers?: Record<string, string>;
  /** Idempotency-Key defaults for mutating requests. */
  idempotency?: ZayIdempotencyConfig;
  /** Optional default request timeout in milliseconds. */
  timeoutMs?: number;
}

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
  }) {
    super(options.message);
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

  const str = qs.toString();

  return str ? `?${str}` : "";
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH"]);

export interface ZayResponseMeta {
  status: number;
  headers: Headers;
  replayed: boolean;
  requestId?: string;
}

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

  get tokenStorage(): TokenStorage {
    return this.authRuntime.tokenStorage;
  }

  async clearToken(): Promise<void> {
    await this.authRuntime.tokenStorage.setToken(null);
  }

  async setToken(token: string | null): Promise<void> {
    await this.authRuntime.tokenStorage.setToken(token);
  }

  async getToken(): Promise<string | null> {
    return this.authRuntime.tokenStorage.getToken();
  }

  async requestWithMeta<T>(
    method: string,
    path: string,
    body?: unknown,
    options: ZayRequestOptions = {},
  ): Promise<{ data: T; meta: ZayResponseMeta }> {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const queryString = buildQueryString(options.query);
    let url = `${this.baseUrl}${normalizedPath}`;

    if (queryString) {
      url += normalizedPath.includes("?") ? `&${queryString.slice(1)}` : queryString;
    }

    const headers = new Headers(this.defaultHeaders);

    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        headers.set(key, value);
      }
    }

    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

    if (body !== undefined && !isFormData && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const upperMethod = method.toUpperCase();

    if (MUTATING_METHODS.has(upperMethod)) {
      const explicitKey = options.idempotencyKey?.trim();

      if (explicitKey) {
        headers.set(IDEMPOTENCY_HEADER, explicitKey);
      } else if (this.idempotencyConfig.autoGenerate && !headers.has(IDEMPOTENCY_HEADER)) {
        headers.set(IDEMPOTENCY_HEADER, createIdempotencyKey(this.idempotencyConfig.keyPrefix));
      }
    }

    const { credentials } = await applyAuthToRequest(normalizedPath, headers, this.authRuntime);

    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let combinedController: AbortController | undefined;
    let onExternalAbort: (() => void) | undefined;
    let requestSignal = options.signal;

    if (typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0) {
      combinedController = new AbortController();
      requestSignal = combinedController.signal;

      if (options.signal) {
        if (options.signal.aborted) {
          combinedController.abort(options.signal.reason);
        } else {
          onExternalAbort = () => combinedController?.abort(options.signal?.reason);
          options.signal.addEventListener("abort", onExternalAbort, { once: true });
        }
      }

      timeoutId = setTimeout(() => {
        combinedController?.abort(new Error(`Request timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }

    const init: RequestInit = {
      method: upperMethod,
      headers,
      signal: requestSignal,
      ...(options.cache ? { cache: options.cache } : {}),
      ...(credentials ? { credentials } : {}),
      ...(body !== undefined
        ? { body: isFormData ? (body as FormData) : JSON.stringify(body) }
        : {}),
    };

    let res: Response;

    try {
      res = await this.fetchImpl(url, init);
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }

      if (options.signal && onExternalAbort) {
        options.signal.removeEventListener("abort", onExternalAbort);
      }
    }

    const requestId = res.headers.get("X-Request-Id") ?? undefined;
    const replayed = res.headers.get(IDEMPOTENCY_REPLAYED_HEADER) === "true";

    if (!res.ok) {
      const rawErr: unknown = await res.json().catch(() => undefined);
      const errBody = (
        rawErr && typeof rawErr === "object" && !Array.isArray(rawErr) ? rawErr : {}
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
        typeof errBody.error === "object" && errBody.error !== null ? errBody.error : undefined;
      const code =
        nestedError?.code ??
        (typeof errBody.error === "string" ? errBody.error : undefined) ??
        errBody.code ??
        `HTTP_${res.status}`;
      const message =
        nestedError?.message ??
        errBody.message ??
        (typeof errBody.error === "string" ? errBody.error : undefined) ??
        getErrorMessage(errBody, res.statusText || `Request failed (${res.status})`);

      throw new ZayApiError({
        status: res.status,
        code,
        message,
        requestId: nestedError?.request_id ?? errBody.requestId ?? errBody.request_id ?? requestId,
        details: nestedError?.details ?? errBody.details,
      });
    }

    await captureAuthTokenFromResponse(res, this.authRuntime);

    const meta: ZayResponseMeta = {
      status: res.status,
      headers: res.headers,
      replayed,
      requestId,
    };

    if (res.status === 204) {
      return { data: undefined as T, meta };
    }

    const text = await res.text();
    let parsed: unknown;

    if (text) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch (err) {
        throw new ZayApiError({
          status: res.status,
          code: "INVALID_JSON_RESPONSE",
          message: `Expected JSON response from ${method} ${path}, received invalid JSON.`,
          requestId,
          details: err instanceof Error ? err.message : undefined,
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
