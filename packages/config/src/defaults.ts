import { PORTS } from "./client.js";

export { PORTS };

/**
 * Single source of truth for default runtime ports, hosts, URLs, and server-side
 * development fallbacks. Never import this module from browser bundles; use
 * `@zay/config/client` for browser-safe constants.
 */
export const DEFAULTS = {
  host: "localhost",
  serverPort: PORTS.server,
  adminPort: PORTS.admin,
  storefrontPort: PORTS.storefront,
  databaseUrl: "postgres://postgres:password@localhost:5432/zay_dev",
  redisUrl: "redis://localhost:6379",
  storageDir: "./uploads",
  authSecret: "zay-dev-secret-change-in-production-32chars!",
} as const;

export function buildOriginUrl(
  port: number,
  host: string = DEFAULTS.host,
  protocol: "http" | "https" = "http",
): string {
  const formattedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  const isDefaultPort =
    (protocol === "http" && port === 80) || (protocol === "https" && port === 443);

  if (isDefaultPort) {
    return `${protocol}://${formattedHost}`;
  }

  return `${protocol}://${formattedHost}:${port}`;
}

export function getDefaultCorsOrigins(ports?: {
  adminPort?: number;
  storefrontPort?: number;
}): string[] {
  return [
    buildOriginUrl(ports?.adminPort ?? PORTS.admin),
    buildOriginUrl(ports?.storefrontPort ?? PORTS.storefront),
  ];
}

export function getDefaultTrustedOrigins(ports?: {
  adminPort?: number;
  storefrontPort?: number;
  serverPort?: number;
}): string[] {
  return [...getDefaultCorsOrigins(ports), buildOriginUrl(ports?.serverPort ?? PORTS.server)];
}
