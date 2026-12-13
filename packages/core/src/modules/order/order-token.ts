import { createHmac, timingSafeEqual } from "node:crypto";

const DEFAULT_GUEST_ORDER_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const TOKEN_DOMAIN_PREFIX = "zay:guest-order:";

function computeSignature(orderId: string, expiresAtHex: string, secret: string): Buffer {
  return createHmac("sha256", secret)
    .update(`${TOKEN_DOMAIN_PREFIX}${orderId}:${expiresAtHex}`)
    .digest();
}

/**
 * Generates a short-lived HMAC-SHA256 guest access token bound to a single order ID.
 * Issued by `POST /store/carts/:id/complete` so unauthenticated shoppers can view their
 * order confirmation without exposing arbitrary order IDs to enumeration.
 */
export function createGuestOrderToken(
  orderId: string,
  secret: string,
  ttlMs = DEFAULT_GUEST_ORDER_TOKEN_TTL_MS,
  nowMs = Date.now(),
): string {
  const expiresAtHex = Math.floor(nowMs + ttlMs).toString(16);
  const sigHex = computeSignature(orderId, expiresAtHex, secret).toString("hex");

  return `${expiresAtHex}.${sigHex}`;
}

/**
 * Verifies a guest order token using constant-time HMAC comparison and expiration check.
 */
export function verifyGuestOrderToken(
  orderId: string,
  token: string | undefined | null,
  secret: string,
  nowMs = Date.now(),
): boolean {
  if (!orderId || !token || !secret) {
    return false;
  }

  const dotIndex = token.indexOf(".");

  if (dotIndex <= 0 || dotIndex !== token.lastIndexOf(".")) {
    return false;
  }

  const expiresAtHex = token.slice(0, dotIndex);
  const providedSigHex = token.slice(dotIndex + 1);

  if (!/^[0-9a-f]+$/i.test(expiresAtHex) || !/^[0-9a-f]{64}$/i.test(providedSigHex)) {
    return false;
  }

  const expiresAt = Number.parseInt(expiresAtHex, 16);

  if (!Number.isFinite(expiresAt) || expiresAt < nowMs) {
    return false;
  }

  const expected = computeSignature(orderId, expiresAtHex, secret);
  const provided = Buffer.from(providedSigHex, "hex");

  if (expected.length !== provided.length) {
    return false;
  }

  return timingSafeEqual(expected, provided);
}
