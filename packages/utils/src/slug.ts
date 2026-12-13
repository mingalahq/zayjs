/**
 * Unicode-safe handle validation pattern allowing lowercase letters (including
 * non-Latin scripts such as Myanmar, Thai, Japanese, Cyrillic, accented Latin),
 * combining marks attached to letters, and digits separated by single hyphens.
 */
export const HANDLE_PATTERN =
  /^(?!.*[\p{Lu}\p{Lt}])[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:-[\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u;

export function isValidHandle(value: string): boolean {
  return HANDLE_PATTERN.test(value);
}

function extractHandleSegments(input: string): string[] {
  return input
    .trim()
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .split("-")
    .map((segment) => segment.replace(/^[\p{M}]+/u, ""))
    .filter((segment) => segment.length > 0 && /^[\p{L}\p{N}]/u.test(segment));
}

/**
 * Generates a URL-safe, Unicode-preserving kebab-case handle from arbitrary titles.
 * Preserves Unicode letters, combining marks (essential for scripts like Myanmar),
 * and digits while collapsing punctuation/whitespace into single hyphens.
 */
export function slugifyHandle(title: string, fallbackPrefix = "item"): string {
  const segments = extractHandleSegments(title);

  if (segments.length === 0) {
    const prefixSegments = extractHandleSegments(fallbackPrefix);
    const safePrefix = prefixSegments.length > 0 ? prefixSegments.join("-") : "item";

    return `${safePrefix}-${Date.now()}`;
  }

  return segments.join("-");
}
