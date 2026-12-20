import { hkdfSync } from "node:crypto";

/**
 * Derives a domain-separated 256-bit subkey from the root `AUTH_SECRET` via HKDF-SHA256.
 *
 * Admin auth, customer auth, and guest order tokens each sign with a distinct subkey, so a
 * compromise or rotation in one signing context does not weaken the others.
 */
export function deriveSubkey(rootSecret: string, context: string): string {
  const derived = hkdfSync(
    "sha256",
    Buffer.from(rootSecret, "utf8"),
    Buffer.from("zayjs-subkey-v1", "utf8"),
    Buffer.from(context, "utf8"),
    32,
  );

  return Buffer.from(derived).toString("hex");
}
