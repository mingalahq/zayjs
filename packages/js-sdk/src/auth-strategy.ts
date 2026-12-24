import { HTTP_HEADERS } from "@zay/types";
import type { AuthMode, AuthStrategyConfig, ResolvedAuthRuntime, TokenStorage } from "./types.js";

export const PUBLISHABLE_KEY_HEADER = HTTP_HEADERS.PUBLISHABLE_API_KEY;
export const SET_AUTH_TOKEN_HEADER = HTTP_HEADERS.SET_AUTH_TOKEN;

export function createMemoryTokenStorage(initialToken: string | null = null): TokenStorage {
  let token: string | null = initialToken;
  return {
    getToken() {
      return token;
    },
    setToken(next) {
      token = next;
    },
  };
}

export function resolveAuthRuntime(
  auth: AuthStrategyConfig | undefined,
  publishableKey?: string,
): ResolvedAuthRuntime {
  const mode: AuthMode = auth?.mode ?? "cookie";
  let tokenStorage = createMemoryTokenStorage();
  let adminTokenStorage = createMemoryTokenStorage();

  if (auth?.mode === "bearer") {
    tokenStorage = auth.tokenStorage ?? tokenStorage;
    adminTokenStorage = auth.adminTokenStorage ?? adminTokenStorage;
  }

  let secretKey: string | undefined;

  if (auth?.mode === "api-key") {
    secretKey = auth.secretKey.trim() || undefined;
  }

  return {
    mode,
    tokenStorage,
    adminTokenStorage,
    secretKey,
    publishableKey: publishableKey?.trim() || undefined,
  };
}

function isPathWithin(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`);
}

function getTokenStorageForPath(path: string, runtime: ResolvedAuthRuntime): TokenStorage {
  if (isPathWithin(path, "/admin") || isPathWithin(path, "/auth/admin")) {
    return runtime.adminTokenStorage;
  }

  return runtime.tokenStorage;
}

/**
 * Applies auth headers and fetch `credentials` according to the active strategy
 * and target path (`/store/*` vs `/admin/*` vs `/auth/*`).
 */
export async function applyAuthToRequest(
  path: string,
  headers: Headers,
  runtime: ResolvedAuthRuntime,
): Promise<{ credentials?: RequestCredentials }> {
  if (
    runtime.publishableKey &&
    isPathWithin(path, "/store") &&
    !headers.has(PUBLISHABLE_KEY_HEADER)
  ) {
    headers.set(PUBLISHABLE_KEY_HEADER, runtime.publishableKey);
  }

  if (runtime.mode === "cookie") {
    return { credentials: "include" };
  }

  if (runtime.mode === "bearer") {
    if (!headers.has("Authorization")) {
      const token = await getTokenStorageForPath(path, runtime).getToken();

      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
    }

    return {};
  }

  // mode === "api-key"
  if (runtime.secretKey && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${runtime.secretKey}`);
  }

  return {};
}

/**
 * Captures Better Auth's `set-auth-token` response header in `bearer` mode
 * so React Native and non-cookie clients stay authenticated automatically.
 *
 * `path` is the request path and selects the Store or Admin session. Defaults to Store.
 */
export async function captureAuthTokenFromResponse(
  response: Response,
  runtime: ResolvedAuthRuntime,
  path = "/store",
): Promise<string | null> {
  if (runtime.mode !== "bearer") {
    return null;
  }

  const token = response.headers.get(SET_AUTH_TOKEN_HEADER)?.trim();

  if (!token) {
    return null;
  }

  await getTokenStorageForPath(path, runtime).setToken(token);

  return token;
}
