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

const INTERNAL_ERROR_PATTERNS: readonly RegExp[] = [
  /violates (foreign key|unique|not-null|check) constraint/i,
  /syntax error at or near/i,
  /relation "[^"]+" does not exist/i,
  /column "[^"]+" does not exist/i,
  /\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+["`\w.]+\s+SET|DELETE\s+FROM|DROP\s+TABLE|ALTER\s+TABLE)\b/i,
  /\b(ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EPIPE)\b/i,
  /\b(TypeError|ReferenceError|SyntaxError|RangeError):/,
  /\bat\s+[\w.$<>]+\s+\([^)]+:\d+:\d+\)/,
  /(?:\/Users\/|\/var\/|C:\\|\/home\/[^/\s]+\/|\/app\/(?:src|dist|node_modules)\/)/,
];

const NETWORK_ERROR_PATTERNS: readonly RegExp[] = [
  /failed to fetch/i,
  /network\s?error/i,
  /load failed/i,
  /network request failed/i,
  /err_network/i,
];

/**
 * Returns `true` when a raw message contains SQL, stack traces, file paths, or
 * low-level runtime details that must not be shown directly to end users.
 */
export function isInternalErrorMessage(message: string): boolean {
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
 * - Redacts SQL/database errors, stack traces, and internal paths.
 */
export function getUserErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  const { code, status, message } = extractRawErrorDetails(error);

  if (message && isNetworkErrorMessage(message)) {
    return "Unable to reach the server. Check your connection and try again.";
  }

  if (code) {
    const normalizedCode = code.trim().toUpperCase();
    const mappedByCode = ERROR_CODE_MESSAGES[normalizedCode];

    if (mappedByCode) {
      // For validation/conflict errors, prefer a clean server message if it is safe and specific
      if (
        (normalizedCode === "VALIDATION_ERROR" ||
          normalizedCode === "INVALID_INPUT" ||
          normalizedCode === "CONFLICT") &&
        message &&
        !isInternalErrorMessage(message)
      ) {
        return message;
      }

      return mappedByCode;
    }
  }

  if (typeof status === "number") {
    if (status >= 500) {
      return "Something went wrong on our side. Please try again.";
    }

    if (status === 401 || status === 403 || status === 429) {
      const mappedByStatus = HTTP_STATUS_MESSAGES[status];

      if (mappedByStatus) {
        return mappedByStatus;
      }
    }

    if (message && !isInternalErrorMessage(message)) {
      return message;
    }

    const mappedByStatus = HTTP_STATUS_MESSAGES[status];

    if (mappedByStatus) {
      return mappedByStatus;
    }
  }

  if (message) {
    if (isInternalErrorMessage(message)) {
      return fallback;
    }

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
