import type {
  AdminAuthStatusDTO,
  AdminSessionDTO,
  InvitePreviewDTO,
  StoreAuthUser,
} from "@zay/types";
import type { ZayHttpClient } from "../client.js";
import { IDEMPOTENCY_HEADER } from "../idempotency.js";
import type { ZayRequestOptions } from "../types.js";

/** Headers that identify the previous session or the sign-in request itself. */
const SIGN_IN_ONLY_HEADERS = new Set(["authorization", "cookie", IDEMPOTENCY_HEADER.toLowerCase()]);

/**
 * Keeps caller headers (tenant, locale, tracing) for the session lookup that follows sign-in, but
 * drops credentials the sign-in just replaced so the lookup cannot return the previous user.
 */
function getSessionLookupHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!headers) {
    return undefined;
  }

  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !SIGN_IN_ONLY_HEADERS.has(name.toLowerCase())),
  );
}

export function createAuthNamespace(client: ZayHttpClient) {
  return {
    /**
     * Storefront customer authentication (`/auth/store/*`).
     * Isolated from admin staff auth (`zay_store` cookie or customer bearer token).
     */
    store: {
      getSession(options?: ZayRequestOptions) {
        return client.get<{ user?: StoreAuthUser | null }>("/auth/store/get-session", options);
      },

      signIn(payload: { email: string; password: string }, options?: ZayRequestOptions) {
        return client.post<{ user?: StoreAuthUser; token?: string }>(
          "/auth/store/sign-in/email",
          payload,
          options,
        );
      },

      signUp(
        payload: { name: string; email: string; password: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ user?: StoreAuthUser; token?: string }>(
          "/auth/store/sign-up/email",
          payload,
          options,
        );
      },

      async signOut(options?: ZayRequestOptions) {
        try {
          await client.post("/auth/store/sign-out", {}, options);
        } finally {
          await client.clearToken("store");
        }
      },

      requestPasswordReset(
        payload: { email: string; redirectTo: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<void>("/auth/store/request-password-reset", payload, options);
      },

      resetPassword(payload: { token: string; newPassword: string }, options?: ZayRequestOptions) {
        return client.post<void>("/auth/store/reset-password", payload, options);
      },
    },

    /**
     * Admin staff authentication (`/auth/admin/*`).
     * Isolated from customer auth (`zay_admin` cookie or admin bearer token).
     */
    admin: {
      status(options?: ZayRequestOptions) {
        return client.get<AdminAuthStatusDTO>("/auth/admin/status", options);
      },

      me(options?: ZayRequestOptions) {
        return client.get<AdminSessionDTO>("/auth/admin/me", options);
      },

      setup(
        payload: { name: string; email: string; password: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<AdminSessionDTO>("/auth/admin/setup", payload, options);
      },

      async signIn(
        payload: { email: string; password: string },
        options?: ZayRequestOptions,
      ): Promise<AdminSessionDTO> {
        await client.post("/auth/admin/sign-in/email", payload, options);
        const meOptions: ZayRequestOptions | undefined = options
          ? {
              signal: options.signal,
              timeoutMs: options.timeoutMs,
              cache: options.cache,
              headers: getSessionLookupHeaders(options.headers),
            }
          : undefined;

        return client.get<AdminSessionDTO>("/auth/admin/me", meOptions);
      },

      getInvite(token: string, options?: ZayRequestOptions) {
        return client.get<{ invite: InvitePreviewDTO }>(
          `/auth/admin/invite/${encodeURIComponent(token)}`,
          options,
        );
      },

      acceptInvite(
        payload: { token: string; name: string; password: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<AdminSessionDTO>("/auth/admin/accept-invite", payload, options);
      },

      requestPasswordReset(
        payload: { email: string; redirectTo: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<void>("/auth/admin/request-password-reset", payload, options);
      },

      resetPassword(payload: { token: string; newPassword: string }, options?: ZayRequestOptions) {
        return client.post<void>("/auth/admin/reset-password", payload, options);
      },

      async signOut(options?: ZayRequestOptions) {
        try {
          await client.post("/auth/admin/sign-out", {}, options);
        } finally {
          await client.clearToken("admin");
        }
      },
    },
  };
}

export type AuthNamespace = ReturnType<typeof createAuthNamespace>;
