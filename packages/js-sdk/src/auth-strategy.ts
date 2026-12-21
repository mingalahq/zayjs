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

  if (auth?.mode === "bearer" && auth.tokenStorage) {
    tokenStorage = auth.tokenStorage;
  }

  let secretKey: string | undefined;

  if (auth?.mode === "api-key") {
    secretKey = auth.secretKey.trim() || undefined;
  }

  return {
    mode,
    tokenStorage,
    secretKey,
    publishableKey: publishableKey?.trim() || undefined,
  };
}

function isStorePath(path: string): boolean {
  return path === "/store" || path.startsWith("/store/") || path.startsWith("/store?");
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
  if (runtime.publishableKey && isStorePath(path) && !headers.has(PUBLISHABLE_KEY_HEADER)) {
    headers.set(PUBLISHABLE_KEY_HEADER, runtime.publishableKey);
  }

  if (runtime.mode === "cookie") {
    return { credentials: "include" };
  }

  if (runtime.mode === "bearer") {
    if (!headers.has("Authorization")) {
      const token = await runtime.tokenStorage.getToken();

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
 */
export async function captureAuthTokenFromResponse(
  response: Response,
  runtime: ResolvedAuthRuntime,
): Promise<string | null> {
  if (runtime.mode !== "bearer") {
    return null;
  }

  const token = response.headers.get(SET_AUTH_TOKEN_HEADER)?.trim();

  if (!token) {
    return null;
  }

  await runtime.tokenStorage.setToken(token);

  return token;
}
