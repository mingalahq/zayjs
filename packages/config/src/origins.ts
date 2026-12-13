const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim();

  if (!trimmed) {
    return "";
  }

  try {
    const url = new URL(trimmed);

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "";
    }

    if (url.username || url.password || url.search || url.hash) {
      return "";
    }

    if (url.pathname !== "" && !/^\/+$/.test(url.pathname)) {
      return "";
    }

    return url.origin;
  } catch {
    return "";
  }
}

/**
 * Parses a comma-separated list of origins (e.g. from CORS_ORIGINS),
 * stripping whitespace and trailing slashes and deduplicating entries.
 */
export function parseOriginList(raw?: string): string[] {
  if (!raw) {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of raw.split(",")) {
    const normalized = normalizeOrigin(part);

    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  return result;
}

/**
 * Returns true if the hostname belongs to localhost, mDNS `.local`, or an
 * RFC-1918 private LAN range (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16).
 */
export function isPrivateLanHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();

  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "[::1]" ||
    (lower.length > 6 && lower.endsWith(".local"))
  ) {
    return true;
  }

  const match = IPV4_PATTERN.exec(lower);

  if (!match) {
    return false;
  }

  const octets = match.slice(1).map(Number);

  if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }

  const [a, b] = octets;

  if (a === 127) {
    return true;
  }

  if (a === 10) {
    return true;
  }

  if (a === 192 && b === 168) {
    return true;
  }

  if (a === 172 && b !== undefined && b >= 16 && b <= 31) {
    return true;
  }

  return false;
}

/**
 * Returns true for `http://` or `https://` origins pointing at localhost or a private LAN IP.
 */
export function isPrivateLanOrigin(origin: string): boolean {
  const normalized = normalizeOrigin(origin);

  if (!normalized) {
    return false;
  }

  try {
    const url = new URL(normalized);
    return isPrivateLanHostname(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Resolves whether an incoming request `Origin` is allowed by CORS policy.
 * Returns the origin string when allowed, or null when rejected.
 */
export function resolveCorsOrigin(
  origin: string,
  allowedOrigins: readonly string[],
  allowLan: boolean,
): string | null {
  if (!origin) {
    return null;
  }

  const normalized = normalizeOrigin(origin);

  if (!normalized) {
    return null;
  }

  if (allowedOrigins.some((allowed) => normalizeOrigin(allowed) === normalized)) {
    return normalized;
  }

  if (allowLan && isPrivateLanOrigin(normalized)) {
    return normalized;
  }

  return null;
}

/**
 * Builds a Better Auth `trustedOrigins` callback that trusts all configured
 * origins and (when `allowLan` is enabled in dev) any incoming private LAN origin.
 */
export function createTrustedOriginsResolver(
  configuredOrigins: readonly string[],
  allowLan: boolean,
): (request?: Request) => string[] {
  const base = Array.from(new Set(configuredOrigins.map(normalizeOrigin).filter(Boolean)));
  return (request?: Request): string[] => {
    if (!allowLan || !request) {
      return base;
    }

    const reqOrigin = request.headers.get("origin");

    if (reqOrigin && isPrivateLanOrigin(reqOrigin)) {
      const normalized = normalizeOrigin(reqOrigin);
      return base.includes(normalized) ? base : [...base, normalized];
    }

    return base;
  };
}
