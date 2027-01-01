export type AuthMode = "cookie" | "bearer" | "api-key";

/**
 * Identifies which bearer session a token belongs to. `"admin"` covers `/admin/*` and
 * `/auth/admin/*`; `"store"` covers every other path.
 */
export type AuthScope = "store" | "admin";

/**
 * Sync or async token persistence adapter.
 * Works with in-memory maps (Node/tests), `localStorage` (web),
 * or `AsyncStorage` / `expo-secure-store` (React Native).
 */
export interface TokenStorage {
  getToken(): string | null | Promise<string | null>;
  setToken(token: string | null): void | Promise<void>;
}

export type AuthStrategyConfig =
  | {
      /** Web browser sessions using HTTP-only cookies (`credentials: "include"`). */
      mode: "cookie";
    }
  | {
      /** Mobile / React Native sessions using `Authorization: Bearer <token>` + `tokenStorage`. */
      mode: "bearer";
      /** Customer (Store) token store. Defaults to an in-memory store. */
      tokenStorage?: TokenStorage;
      /**
       * Admin staff token store for `/admin/*` and `/auth/admin/*`. Defaults to a separate
       * in-memory store. Reusing the `tokenStorage` adapter here makes both sessions share a token.
       */
      adminTokenStorage?: TokenStorage;
    }
  | {
      /** Server-to-server admin scripts using `Authorization: Bearer sk_zay_*`. */
      mode: "api-key";
      /** Static secret API key (`sk_zay_*`) used when `mode === "api-key"`. */
      secretKey: string;
    };

export interface ResolvedAuthRuntime {
  mode: AuthMode;
  tokenStorage: TokenStorage;
  adminTokenStorage: TokenStorage;
  secretKey?: string;
  publishableKey?: string;
}

export type QueryParamValue = string | number | boolean | undefined | null;

export type QueryParams = Record<string, QueryParamValue>;

export interface ZayRequestOptions {
  headers?: Record<string, string>;
  query?: QueryParams;
  signal?: AbortSignal;
  /**
   * Optional per-request timeout in milliseconds. Covers the whole request: auth token lookup,
   * `fetch`, and reading the response body.
   */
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

export interface ZayResponseMeta {
  status: number;
  headers: Headers;
  replayed: boolean;
  requestId?: string;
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
