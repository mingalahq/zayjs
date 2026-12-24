const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_ULA_PATTERN = /^f[cd][0-9a-f]{2}:[0-9a-f:]+$/i;

/**
 * Normalizes a strict HTTP/HTTPS origin string to match browser `Origin` header semantics.
 *
 * Rejects credentials, query strings, fragments, non-empty paths, non-HTTP(S) schemes,
 * and malformed URLs by returning `""`.
 */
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
 * Parses a comma-separated list of origins (e.g. from `CORS_ORIGINS`),
 * normalizing valid entries and deduplicating while preserving order.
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
 * Parses a canonical dotted-quad IPv4 string into its 4 numeric octets (`0–255`),
 * or returns `null` when malformed or containing leading-zero octets (to avoid
 * octal/decimal parser differentials).
 */
export function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const match = IPV4_PATTERN.exec(ip);

  if (!match) {
    return null;
  }

  const rawOctets = [match[1]!, match[2]!, match[3]!, match[4]!];

  for (const segment of rawOctets) {
    if (segment.length > 1 && segment.startsWith("0")) {
      return null;
    }
  }

  const a = Number(rawOctets[0]);
  const b = Number(rawOctets[1]);
  const c = Number(rawOctets[2]);
  const d = Number(rawOctets[3]);

  if (a > 255 || b > 255 || c > 255 || d > 255) {
    return null;
  }

  return [a, b, c, d];
}

/**
 * Returns `true` if the canonical dotted-quad IPv4 address belongs to loopback
 * (`127.0.0.0/8`) or RFC-1918 private LAN ranges (`10.0.0.0/8`, `172.16.0.0/12`,
 * `192.168.0.0/16`).
 *
 * Explicitly excludes link-local (`169.254.0.0/16`, cloud metadata) and
 * unspecified (`0.0.0.0/8`) addresses.
 */
export function isPrivateIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);

  if (!octets) {
    return false;
  }

  const [a, b] = octets;

  if (a === 127 || a === 10) {
    return true;
  }

  if (a === 192 && b === 168) {
    return true;
  }

  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }

  return false;
}

function isPrivateIpv6Lan(hostname: string): boolean {
  const unbracketed =
    hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;

  if (unbracketed === "::1") {
    return true;
  }

  // Unique-local IPv6 LAN (fc00::/7). Explicitly excludes link-local (fe80::/10) and "::".
  return IPV6_ULA_PATTERN.test(unbracketed);
}

/**
 * Returns `true` if the hostname belongs to `localhost`, mDNS `.local`,
 * IPv4 loopback / RFC-1918 private LAN, IPv6 loopback (`::1`), or IPv6 ULA (`fc00::/7`).
 *
 * Note: Private LAN classification is a network-locality check only and does not
 * establish authentication or trust on its own.
 */
export function isPrivateLanHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();

  if (!lower) {
    return false;
  }

  if (lower === "localhost" || (lower.length > 6 && lower.endsWith(".local"))) {
    return true;
  }

  if (isPrivateIpv6Lan(lower)) {
    return true;
  }

  return isPrivateIpv4(lower);
}

/**
 * Returns `true` for `http://` or `https://` origins pointing at localhost or a private LAN host.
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
 * Builds a pre-normalized CORS origin resolver that normalizes `allowedOrigins`
 * once into a `Set` for O(1) per-request lookups on high-throughput servers.
 */
export function createCorsOriginResolver(
  allowedOrigins: readonly string[],
  allowLan: boolean,
): (origin: string) => string | null {
  const allowedSet = new Set<string>();

  for (const allowed of allowedOrigins) {
    const normalized = normalizeOrigin(allowed);

    if (normalized) {
      allowedSet.add(normalized);
    }
  }

  return (origin: string): string | null => {
    if (!origin) {
      return null;
    }

    const normalized = normalizeOrigin(origin);

    if (!normalized) {
      return null;
    }

    if (allowedSet.has(normalized)) {
      return normalized;
    }

    if (allowLan && isPrivateLanOrigin(normalized)) {
      return normalized;
    }

    return null;
  };
}

/**
 * Resolves whether an incoming request `Origin` is allowed by CORS policy.
 * Returns the normalized origin string when allowed, or `null` when rejected.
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

  for (const allowed of allowedOrigins) {
    if (normalizeOrigin(allowed) === normalized) {
      return normalized;
    }
  }

  if (allowLan && isPrivateLanOrigin(normalized)) {
    return normalized;
  }

  return null;
}

/**
 * Builds a Better Auth `trustedOrigins` callback that trusts all normalized configured
 * origins and (when `allowLan` is explicitly enabled) an incoming private LAN origin.
 */
export function createTrustedOriginsResolver(
  configuredOrigins: readonly string[],
  allowLan: boolean,
): (request?: Request) => string[] {
  const baseSet = new Set<string>();

  for (const origin of configuredOrigins) {
    const normalized = normalizeOrigin(origin);

    if (normalized) {
      baseSet.add(normalized);
    }
  }

  const base = Array.from(baseSet);

  return (request?: Request): string[] => {
    if (!allowLan || !request) {
      return base;
    }

    const reqOrigin = request.headers.get("origin");

    if (!reqOrigin) {
      return base;
    }

    const normalized = normalizeOrigin(reqOrigin);

    if (!normalized || !isPrivateLanOrigin(normalized)) {
      return base;
    }

    if (baseSet.has(normalized)) {
      return base;
    }

    return [...base, normalized];
  };
}
