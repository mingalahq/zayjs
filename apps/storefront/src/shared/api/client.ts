import { resolveClientApiUrl } from "@zay/config/client";
import { createZaySDK, ZayApiError, type ZaySDK } from "@zay/js-sdk";

export const STORE_PROXY_BASE_PATH = "/api/zay";

export function getStoreApiUrl(): string {
  if (typeof window === "undefined") {
    return resolveClientApiUrl(process.env.ZAY_SERVER_URL);
  }

  return STORE_PROXY_BASE_PATH;
}

export const STORE_API_URL = getStoreApiUrl();

export { ZayApiError };

let cachedDefaultUrl: string | null = null;
let cachedDefaultSdk: ZaySDK | null = null;

/**
 * Returns a typed `@zay/js-sdk` instance configured for Storefront cookie sessions.
 * In the browser, calls the same-origin `/api/zay` Next.js proxy so upstream
 * server URLs stay hidden and session cookies remain first-party.
 */
export function getStoreSdk(baseUrl?: string): ZaySDK {
  const resolvedBaseUrl = baseUrl ?? getStoreApiUrl();
  const isBrowser = typeof window !== "undefined";

  if (isBrowser && !baseUrl && cachedDefaultSdk && cachedDefaultUrl === resolvedBaseUrl) {
    return cachedDefaultSdk;
  }

  const publishableKey = isBrowser
    ? undefined
    : process.env.ZAY_PUBLISHABLE_KEY?.trim() || undefined;
  const sdk = createZaySDK({
    baseUrl: resolvedBaseUrl,
    auth: { mode: "cookie" },
    publishableKey,
  });

  if (isBrowser && !baseUrl) {
    cachedDefaultUrl = resolvedBaseUrl;
    cachedDefaultSdk = sdk;
  }

  return sdk;
}
