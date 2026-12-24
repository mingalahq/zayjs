/** Longer messages are cut so one failure cannot flood logs or slow down masking. */
const MAX_DIAGNOSTIC_LENGTH = 4000;

const CREDENTIAL_MASKS: ReadonlyArray<readonly [pattern: RegExp, replacement: string]> = [
  [/:\/\/[^\s/@]*@/g, "://[REDACTED]@"],
  [/\bbearer\s+\S+/gi, "Bearer [REDACTED]"],
  [/\beyJ[\w-]{5,}\.[\w.-]+/g, "[REDACTED]"],
  [/\b(?:sk|rk)_[a-z]+_\w+/gi, "[REDACTED]"],
  [/\bwhsec_\w+/gi, "[REDACTED]"],
  [
    /((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)["']?\s?[=:]\s?["']?)[^\s"',;&]+/gi,
    "$1[REDACTED]",
  ],
];

function getRawMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name;
  }

  if (typeof error === "object" && error !== null && "message" in error) {
    return String(error.message);
  }

  return String(error);
}

/**
 * Returns the real failure reason for server logs and startup errors, with credentials masked.
 *
 * Never send the result to a client: it can contain file paths and SQL. Use `getErrorMessage`
 * from `@zay/utils` for anything a user sees.
 */
export function getDiagnosticMessage(error: unknown): string {
  const rawMessage = getRawMessage(error);

  return CREDENTIAL_MASKS.reduce(
    (message, [pattern, replacement]) => message.replace(pattern, replacement),
    rawMessage.slice(0, MAX_DIAGNOSTIC_LENGTH),
  );
}
