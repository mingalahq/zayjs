import { HTTP_HEADERS, MAX_IDEMPOTENCY_KEY_LENGTH } from "@zay/types";

export const IDEMPOTENCY_HEADER = HTTP_HEADERS.IDEMPOTENCY_KEY;
export const IDEMPOTENCY_REPLAYED_HEADER = HTTP_HEADERS.IDEMPOTENCY_REPLAYED;
export { MAX_IDEMPOTENCY_KEY_LENGTH };

function generateUuidV4(): string {
  const cryptoApi = globalThis.crypto;

  if (typeof cryptoApi?.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }

  const bytes = new Uint8Array(16);

  if (typeof cryptoApi?.getRandomValues === "function") {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  // RFC 4122 v4 version & variant bits
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Generates an isomorphic, RFC-4122 v4 idempotency key safe for browsers,
 * React Native, and Node.js. Guaranteed to fit within `@zay/core`'s 255-char limit.
 */
export function createIdempotencyKey(prefix?: string): string {
  const uuid = generateUuidV4();
  const normalizedPrefix = prefix?.trim();

  if (!normalizedPrefix) {
    return uuid;
  }

  const maxPrefixLength = MAX_IDEMPOTENCY_KEY_LENGTH - uuid.length;
  const safePrefix = normalizedPrefix.slice(0, Math.max(0, maxPrefixLength));

  return `${safePrefix}${uuid}`;
}

/**
 * Convenience helper to construct a request-options object carrying an `Idempotency-Key`.
 * Pass an explicit `key` to reuse the same key across retries, or omit to generate a new one.
 */
export function withIdempotency(key?: string, prefix?: string): { idempotencyKey: string } {
  return {
    idempotencyKey: key?.trim() || createIdempotencyKey(prefix),
  };
}
