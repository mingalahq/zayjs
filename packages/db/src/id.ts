import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Generates a compact, URL-safe, lexicographically sortable prefixed entity ID
 * (e.g. "rol_01J...", "lnk_01J...", "pay_01J...").
 */
export function generateEntityId(prefix: string): string {
  const timestamp = Date.now();
  let timePart = "";
  let remaining = timestamp;

  for (let i = 0; i < 10; i++) {
    timePart = ALPHABET[remaining % 32]! + timePart;
    remaining = Math.floor(remaining / 32);
  }

  const randBytes = randomBytes(10);
  let randPart = "";

  for (let i = 0; i < randBytes.length; i++) {
    randPart += ALPHABET[randBytes[i]! % 32]!;
  }

  return `${prefix}_${timePart}${randPart}`;
}
