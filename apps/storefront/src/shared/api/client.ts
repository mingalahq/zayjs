import { resolveClientApiUrl } from "@zay/config/client";
import { createZaySDK, ZayApiError, type ZaySDK } from "@zay/js-sdk";

export function getStoreApiUrl(): string {
  const configuredUrl =
    typeof window === "undefined"
      ? (process.env.ZAY_SERVER_URL ?? process.env.NEXT_PUBLIC_ZAY_SERVER_URL)
      : process.env.NEXT_PUBLIC_ZAY_SERVER_URL;

  return resolveClientApiUrl(configuredUrl);
}

export const STORE_API_URL = getStoreApiUrl();

export { ZayApiError };

let cachedDefaultUrl: string | null = null;
let cachedDefaultSdk: ZaySDK | null = null;

/**
 * Returns a typed `@zay/js-sdk` instance configured for Storefront cookie sessions.
 * Reuses a cached instance in the browser when called with the default API URL.
 */
export function getStoreSdk(baseUrl?: string): ZaySDK {
  const resolvedBaseUrl = baseUrl ?? getStoreApiUrl();
  const isBrowser = typeof window !== "undefined";

  if (isBrowser && !baseUrl && cachedDefaultSdk && cachedDefaultUrl === resolvedBaseUrl) {
    return cachedDefaultSdk;
  }

  const publishableKey = process.env.NEXT_PUBLIC_ZAY_PUBLISHABLE_KEY?.trim() || undefined;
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
