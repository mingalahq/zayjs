import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Computes a prefixed SHA-256 hex digest for secret tokens (API keys, staff invites).
 */
export function hashSecretToken(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

/**
 * Constant-time string comparison for secret tokens and token hashes.
 */
export function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);

  if (bufA.length !== bufB.length) {
    return false;
  }

  return timingSafeEqual(bufA, bufB);
}

/**
 * Generates a cryptographically random prefixed token and its redacted display form.
 */
export function generatePrefixedToken(
  prefix: string,
  byteLength = 20,
): { token: string; redacted: string } {
  const raw = randomBytes(byteLength).toString("hex");
  const token = `${prefix}${raw}`;
  const redacted = `${prefix}${raw.slice(0, 4)}***${raw.slice(-4)}`;

  return { token, redacted };
}
