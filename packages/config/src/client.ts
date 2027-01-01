/**
 * Browser-safe runtime URL helpers (zero Node.js imports, zero secret access).
 * Safe to import from Vite (Admin) and Next.js Client/Server Components (Storefront).
 */
export const PORTS = {
  server: 9000,
  admin: 5173,
  storefront: 3000,
} as const;

/**
 * Shared browser-safe framework fallback constants for Storefront applications.
 * Runtime Admin Store Settings always take precedence when configured.
 */
export const STOREFRONT_DEFAULTS = {
  storeName: "Zay Store",
  storefrontTitle: "Zay Storefront",
  currencyCode: "usd",
  regionCookieName: "zay_region_id",
  cartStorageKey: "zay_store_cart_id",
  regionStorageKey: "zay_store_region_id",
} as const;

/**
 * Shared browser-safe framework fallback constants for Admin Console applications.
 * Runtime Admin Store Settings always take precedence when configured.
 */
export const ADMIN_DEFAULTS = {
  brandName: "ZayJS",
  storeName: STOREFRONT_DEFAULTS.storeName,
  currencyCode: STOREFRONT_DEFAULTS.currencyCode,
  checklistDismissedKey: "zay_admin_checklist_dismissed",
} as const;

interface BrowserLocationLike {
  protocol?: string;
  hostname?: string;
}

interface GlobalWithWindow {
  window?: {
    location?: BrowserLocationLike;
  };
}

export interface ProxyEnvConfig {
  readonly isProduction: boolean;
  readonly serverUrl?: string;
  readonly publishableKey?: string;
  /**
   * Optional lowercase HTTP header name injected by a trusted reverse proxy
   * (e.g. `"x-real-ip"` behind Nginx/Caddy, or `"cf-connecting-ip"` behind Cloudflare).
   * When unset, proxies fall back to the direct socket peer address.
   */
  readonly trustProxyIpHeader?: string;
}

export function formatHostWithPort(
  protocol: "http:" | "https:",
  hostname: string,
  port: number,
): string {
  const formattedHost =
    hostname.includes(":") && !hostname.startsWith("[") ? `[${hostname}]` : hostname;
  const isDefaultPort =
    (protocol === "http:" && port === 80) || (protocol === "https:" && port === 443);

  if (isDefaultPort) {
    return `${protocol}//${formattedHost}`;
  }

  return `${protocol}//${formattedHost}:${port}`;
}

/**
 * Loads hosting-agnostic runtime environment settings for Admin/Storefront
 * BFF proxy handlers and SSR API clients without reading `process.env` directly
 * across app code.
 */
export function loadProxyEnv(
  rawEnv: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
): ProxyEnvConfig {
  const nodeEnv = rawEnv.NODE_ENV?.trim().toLowerCase();
  const serverUrl = rawEnv.ZAY_SERVER_URL?.trim() || undefined;
  const publishableKey = rawEnv.ZAY_PUBLISHABLE_KEY?.trim() || undefined;
  const trustProxyIpHeader = rawEnv.TRUST_PROXY_IP_HEADER?.trim().toLowerCase() || undefined;

  return {
    isProduction: nodeEnv === "production",
    serverUrl,
    publishableKey,
    trustProxyIpHeader,
  };
}

/**
 * Resolves the ZayJS server base URL for frontend apps:
 * 1. Explicit env override (`ZAY_SERVER_URL`) when set.
 * 2. In a browser without an override: derives `<protocol>//<window.location.hostname>:<port>`
 *    so both `localhost` and same-Wi-Fi LAN IPs work automatically with zero config.
 * 3. In SSR / Node without an override: falls back to `http://localhost:<port>`.
 */
export function resolveClientApiUrl(
  explicitUrl?: string,
  defaultPort: number = PORTS.server,
): string {
  const trimmed = explicitUrl?.trim();

  if (trimmed) {
    return trimmed.replace(/\/+$/, "");
  }

  const win = (globalThis as GlobalWithWindow).window;
  const hostname = win?.location?.hostname?.trim();

  if (hostname) {
    const protocol = win?.location?.protocol === "https:" ? "https:" : "http:";

    return formatHostWithPort(protocol, hostname, defaultPort);
  }

  return formatHostWithPort("http:", "localhost", defaultPort);
}
