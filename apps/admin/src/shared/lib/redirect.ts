const AUTH_ROUTES = new Set(["/login", "/invite", "/forgot-password", "/reset-password"]);

/**
 * Validates post-login redirect targets so only safe, internal non-auth paths are followed.
 */
export function sanitizeRedirectPath(from: unknown): string {
  if (typeof from !== "string") {
    return "/";
  }

  const trimmed = from.trim();

  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }

  const pathname = trimmed.split(/[?#]/)[0] ?? "/";

  if (AUTH_ROUTES.has(pathname)) {
    return "/";
  }

  return trimmed;
}
