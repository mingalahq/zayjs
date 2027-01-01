/**
 * Safe user-facing error mapping and sanitization for ZayJS applications.
 *
 * Maps structured backend error codes and HTTP status codes to concise,
 * sentence-case messages while preventing raw SQL, stack traces, internal
 * paths, or low-level runtime exceptions from reaching end users.
 */

export interface StructuredErrorLike {
  code?: unknown;
  status?: unknown;
  message?: unknown;
  error?: unknown;
}

const ERROR_CODE_MESSAGES: Record<string, string> = {
  BAD_REQUEST: "The request could not be processed. Please check your input.",
  UNAUTHORIZED: "Your session has expired. Please sign in again.",
  INVALID_API_KEY: "API key is invalid or revoked. Check your configuration.",
  FORBIDDEN: "You do not have permission to perform this action.",
  NOT_FOUND: "The requested item could not be found.",
  VALIDATION_ERROR: "Please check your input and try again.",
  INVALID_INPUT: "Please check your input and try again.",
  CONFLICT: "This record conflicts with an existing item.",
  ADMIN_EXISTS: "An admin account already exists. Please sign in.",
  RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
  RATE_LIMIT_EXCEEDED: "Too many requests. Please wait a moment and try again.",
  IDEMPOTENCY_CONFLICT: "A conflicting request was already processed. Please retry with a new key.",
  IDEMPOTENCY_KEY_MISMATCH: "This request key was already used with different parameters.",
  IDEMPOTENCY_IN_PROGRESS: "A matching request is already in progress. Please wait a moment.",
  INVALID_IDEMPOTENCY_KEY: "Invalid request idempotency key. Please try again.",
  INSUFFICIENT_INVENTORY: "Not enough stock is available to complete this request.",
  PAYMENT_FAILED: "Payment could not be processed. Please try another method.",
  MODULE_DB_ISOLATION_ERROR: "Module database access was blocked by isolation rules.",
  REMOTE_QUERY_LIMIT_EXCEEDED: "Query result limit exceeded. Narrow your filters and try again.",
  INTERNAL_SERVER_ERROR: "Something went wrong on our side. Please try again.",
  INTERNAL_ERROR: "Something went wrong on our side. Please try again.",
  SERVICE_UNAVAILABLE: "The service is temporarily unavailable. Please try again shortly.",
};

const HTTP_STATUS_MESSAGES: Record<number, string> = {
  400: "The request could not be processed. Please check your input.",
  401: "Your session has expired. Please sign in again.",
  403: "You do not have permission to perform this action.",
  404: "The requested item could not be found.",
  408: "The request timed out. Please try again.",
  409: "This action conflicts with the current state. Refresh and try again.",
  422: "Please review the highlighted fields and try again.",
  429: "Too many requests. Please wait a moment and try again.",
};

/** Longer messages are never user-facing copy, and the limit keeps pattern matching fast. */
const MAX_USER_MESSAGE_LENGTH = 2000;

const SQL_PATTERNS: readonly RegExp[] = [
  /violates (?:foreign key|unique|not-null|check|exclusion) constraint/i,
  /syntax error at or near/i,
  /\b(?:relation|column) "[^"]+"(?: of relation "[^"]+")? (?:does not exist|already exists)/i,
  /\bfailed query:/i,
  /\binvalid input syntax for type\b/i,
  /\b(?:deadlock detected|password authentication failed|could not serialize access)\b/i,
  // Uppercase keywords are SQL. Lowercase ones also need SQL structure, because sentences such
  // as "Please select one item from the list" are normal copy.
  /\bSELECT\b[\s\S]*?\bFROM\b/,
  /\bselect\s+[\w."`()*]+(?:\s*,\s*[\w."`()*]+)*\s+from\s+(?!(?:the|this|these|that|those|your|our|a|an)\b)["`\w]/i,
  /\binsert\s+into\s+["`\w.]+\s*(?:\(|values\b|select\b|default\b)/i,
  /\bUPDATE\s+["`\w.]+\s+SET\b/,
  /\bupdate\s+["`\w.]+\s+set\s+["`\w.]+\s*=/i,
  /\bdelete\s+from\s+(?!(?:the|this|these|that|those|your|our|a|an)\b)["`\w]/i,
  /\b(?:drop|alter)\s+table\b/i,
];

const RUNTIME_PATTERNS: readonly RegExp[] = [
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|AggregateError|URIError|EvalError):/,
  /\bcannot (?:read|set) propert(?:y|ies) (?:of|'|")/i,
  /\bis not (?:a function|a constructor|iterable)\b/i,
  /\bunexpected (?:token|end of JSON)\b/i,
  /\bcannot find (?:module|package) ['"]/i,
  /\b(?:ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EPIPE|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|EADDRINUSE)\b/i,
  /\b(?:ENOENT|EACCES|EPERM|EEXIST|EISDIR|ENOTDIR|EMFILE|ENOSPC)\b/,
];

const PATH_PATTERNS: readonly RegExp[] = [
  /\bat\s+(?:async\s+)?[\w.$<>]+\s+\([^)]+:\d+:\d+\)/,
  /\bfile:\/\/\//i,
  // The leading boundary keeps URL paths such as https://example.com/home/sale/ visible.
  /(?:^|[^\w-])\/(?:Users|var|etc|usr|opt|srv|tmp|private)\//,
  /(?:^|[^\w-])\/(?:home|root)\/[^/\s]+\//,
  /\/app\/(?:src|dist|node_modules)\//,
  /\bnode_modules[\\/]/,
  /\b[A-Za-z]:\\/,
];

const SECRET_PATTERNS: readonly RegExp[] = [
  // Credentials inside a URL, and any datastore URL.
  /:\/\/[^\s/@:]*:[^\s/@]+@/,
  /\b(?:postgres(?:ql)?|mysql|rediss?|mongodb(?:\+srv)?|amqps?):\/\//i,
  // Tokens contain digits, so "Bearer authentication is required" stays visible.
  /\bbearer\s+(?=\S*\d)[\w.~+/=-]{8,}/i,
  /\beyJ[\w-]{5,}\.[\w-]+/,
  /\b(?:sk|rk)_[a-z]+_\w{6,}/i,
  /\bwhsec_\w{6,}/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_\w{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)["']?\s?=\s?\S/i,
  /["'](?:password|passwd|secret|token|api[_-]?key|access[_-]?key)["']\s?:\s?["']/i,
];

const INTERNAL_ERROR_PATTERNS: readonly RegExp[] = [
  ...SQL_PATTERNS,
  ...RUNTIME_PATTERNS,
  ...PATH_PATTERNS,
  ...SECRET_PATTERNS,
];

/** Codes whose server message explains what to fix, so it is preferred when it is safe. */
const CODES_WITH_SPECIFIC_MESSAGES: ReadonlySet<string> = new Set([
  "VALIDATION_ERROR",
  "INVALID_INPUT",
  "CONFLICT",
]);

const NETWORK_ERROR_PATTERNS: readonly RegExp[] = [
  /failed to fetch/i,
  /network\s?error/i,
  /load failed/i,
  /network request failed/i,
  /err_network/i,
];

/**
 * Returns `true` when a raw message contains SQL, stack traces, file paths, credentials, or
 * low-level runtime details that must not be shown directly to end users. Messages longer
 * than 2,000 characters are always treated as internal.
 *
 * This is a safety net based on known patterns, not a guarantee: servers must still avoid
 * putting secrets in client-facing messages.
 */
export function isInternalErrorMessage(message: string): boolean {
  if (message.length > MAX_USER_MESSAGE_LENGTH) {
    return true;
  }

  return INTERNAL_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

function isNetworkErrorMessage(message: string): boolean {
  return NETWORK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

function extractRawErrorDetails(error: unknown): {
  code?: string;
  status?: number;
  message?: string;
} {
  if (error instanceof Error) {
    const structured = error as Error & StructuredErrorLike;
    let code: string | undefined;

    if (typeof structured.code === "string") {
      code = structured.code;
    } else if (typeof structured.error === "string") {
      code = structured.error;
    }

    return {
      code,
      status: typeof structured.status === "number" ? structured.status : undefined,
      message: error.message || undefined,
    };
  }

  if (typeof error === "object" && error !== null) {
    const record = error as StructuredErrorLike;
    let code: string | undefined;

    if (typeof record.code === "string") {
      code = record.code;
    } else if (typeof record.error === "string") {
      code = record.error;
    }

    const status = typeof record.status === "number" ? record.status : undefined;
    const message = typeof record.message === "string" ? record.message : undefined;

    return { code, status, message };
  }

  return {};
}

/**
 * Resolves a safe, human-readable error message suitable for toast notifications
 * and inline error banners.
 *
 * - Maps known backend error codes and HTTP status codes to clear messages.
 * - Detects network connectivity failures.
 * - Redacts SQL/database errors, stack traces, internal paths, and credentials.
 */
function resolveErrorCodeMessage(code: string, message: string | undefined): string | undefined {
  const normalizedCode = code.trim().toUpperCase();
  const mappedByCode = ERROR_CODE_MESSAGES[normalizedCode];

  if (!mappedByCode) {
    return undefined;
  }

  if (
    CODES_WITH_SPECIFIC_MESSAGES.has(normalizedCode) &&
    message &&
    !isInternalErrorMessage(message)
  ) {
    return message;
  }

  return mappedByCode;
}

function resolveHttpStatusMessage(status: number, message: string | undefined): string | undefined {
  if (status >= 500) {
    return "Something went wrong on our side. Please try again.";
  }

  if (status === 401 || status === 403 || status === 429) {
    return HTTP_STATUS_MESSAGES[status];
  }

  if (message && !isInternalErrorMessage(message)) {
    return message;
  }

  return HTTP_STATUS_MESSAGES[status];
}

export function getUserErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  const { code, status, message } = extractRawErrorDetails(error);

  if (code) {
    const mappedByCode = resolveErrorCodeMessage(code, message);

    if (mappedByCode) {
      return mappedByCode;
    }
  }

  // A real HTTP status means the server answered, so its wording is not a connection failure.
  if (!status && message && isNetworkErrorMessage(message)) {
    return "Unable to reach the server. Check your connection and try again.";
  }

  if (typeof status === "number") {
    const mappedByStatus = resolveHttpStatusMessage(status, message);

    if (mappedByStatus) {
      return mappedByStatus;
    }
  }

  if (message && !isInternalErrorMessage(message)) {
    return message;
  }

  return fallback;
}

/**
 * Formats a standardized action error message:
 * `"Unable to [action] [resource]. [Safe detail]"`
 */
export function formatActionError(
  action: string,
  resource: string,
  error?: unknown,
): { title: string; description?: string } {
  const title = `Unable to ${action} ${resource}.`;

  if (error === undefined) {
    return { title };
  }

  const description = getUserErrorMessage(error, "Please try again.");

  return { title, description };
}
