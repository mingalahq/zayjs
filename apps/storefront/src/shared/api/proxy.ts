import { loadProxyEnv, resolveClientApiUrl } from "@zay/config/client";

const ALLOWED_SINGLE_ROOTS = new Set(["store"]);

/**
 * Resolves the upstream ZayJS server URL used exclusively by server-side SSR
 * calls and the `/api/zay/[...path]` proxy route handler.
 */
export function getUpstreamServerUrl(): string {
  return resolveClientApiUrl(loadProxyEnv().serverUrl);
}

/**
 * Strictly allowlists storefront-scoped API paths (`store/*` and `auth/store/*`)
 * and rejects traversal segments or admin/internal surfaces.
 */
export function isAllowedStoreProxyPath(segments: readonly string[]): boolean {
  if (segments.length === 0) {
    return false;
  }

  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || segment.includes("\\")) {
      return false;
    }

    if (segment.includes("%2e") || segment.includes("%2E")) {
      return false;
    }
  }

  const [first, second] = segments;

  if (first === "store" && second === "health") {
    return false;
  }

  if (first && ALLOWED_SINGLE_ROOTS.has(first)) {
    return true;
  }

  if (first === "auth" && second === "store") {
    return true;
  }

  return false;
}

/**
 * Rewrites upstream `Set-Cookie` headers so cookies bind as first-party to the
 * Storefront origin (strips upstream `Domain`), and drops `Secure` only when
 * serving local plain HTTP development requests.
 */
export function rewriteUpstreamSetCookie(cookieHeader: string, isHttpsRequest: boolean): string {
  let rewritten = cookieHeader
    .replace(/;\s*Domain=[^;]*/gi, "")
    .replace(/;\s*SameSite=None\b/gi, "; SameSite=Lax");

  if (!isHttpsRequest) {
    rewritten = rewritten.replace(/;\s*Secure\b/gi, "");
  }

  return rewritten;
}
