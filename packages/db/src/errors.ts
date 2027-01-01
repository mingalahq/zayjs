/**
 * Stable, typed persistence errors for `@zay/db`.
 *
 * Raw driver failures (PostgreSQL SQLSTATE codes and Node network `errno`
 * codes) are normalised through `toPersistenceError` so callers can branch on a
 * class instead of matching message text. Business-rule errors such as
 * `InsufficientInventoryError` stay separate from this hierarchy.
 */

export interface PersistenceErrorOptions {
  /** PostgreSQL SQLSTATE, Node network `errno` code, or `PERSISTENCE_ERROR`. */
  code?: string;
  /** Constraint that rejected the write, when reported by the driver. */
  constraint?: string;
  /** Table that rejected the write, when reported by the driver. */
  table?: string;
  /** Human-readable driver detail, when reported by the driver. */
  detail?: string;
  /** Original driver failure, preserved for logging and debugging. */
  cause?: unknown;
}

type PersistenceErrorConstructor = new (
  message: string,
  options?: PersistenceErrorOptions,
) => PersistenceError;

const UNIQUE_VIOLATION = "23505";

const FOREIGN_KEY_VIOLATION = "23503";

const NOT_NULL_VIOLATION = "23502";

const CHECK_VIOLATION = "23514";

const SERIALIZATION_FAILURE = "40001";

const DEADLOCK_DETECTED = "40P01";

const CONNECTION_FAILURE = "08006";

/** SQLSTATE class 08 (connection exception), admin shutdown, and Node network errno codes. */
const CONNECTION_CODES = new Set([
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
  "08007",
  "57P01",
  "57P02",
  "57P03",
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EPIPE",
  "ETIMEDOUT",
]);

/**
 * Base class for every persistence failure surfaced by `@zay/db`.
 *
 * `code` always carries a PostgreSQL SQLSTATE, a Node network code, or
 * `PERSISTENCE_ERROR` for non-driver failures.
 */
export class PersistenceError extends Error {
  readonly code: string;
  readonly constraint?: string;
  readonly table?: string;
  readonly detail?: string;

  constructor(message: string, options: PersistenceErrorOptions = {}) {
    super(message);
    this.name = new.target.name;
    this.code = options.code ?? "PERSISTENCE_ERROR";

    if (options.constraint !== undefined) {
      this.constraint = options.constraint;
    }

    if (options.table !== undefined) {
      this.table = options.table;
    }

    if (options.detail !== undefined) {
      this.detail = options.detail;
    }

    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/** SQLSTATE `23505`: a unique constraint rejected the write (duplicate value). */
export class UniqueConstraintViolationError extends PersistenceError {
  constructor(message: string, options: PersistenceErrorOptions = {}) {
    super(message, { ...options, code: options.code ?? UNIQUE_VIOLATION });
  }
}

/** SQLSTATE `23503`: a foreign key referenced a row that does not exist. */
export class ForeignKeyViolationError extends PersistenceError {
  constructor(message: string, options: PersistenceErrorOptions = {}) {
    super(message, { ...options, code: options.code ?? FOREIGN_KEY_VIOLATION });
  }
}

/** SQLSTATE `23502`: a `NOT NULL` column received a null value. */
export class NotNullViolationError extends PersistenceError {
  constructor(message: string, options: PersistenceErrorOptions = {}) {
    super(message, { ...options, code: options.code ?? NOT_NULL_VIOLATION });
  }
}

/** SQLSTATE `23514`: a `CHECK` constraint rejected the write. */
export class CheckConstraintViolationError extends PersistenceError {
  constructor(message: string, options: PersistenceErrorOptions = {}) {
    super(message, { ...options, code: options.code ?? CHECK_VIOLATION });
  }
}

/** SQLSTATE `40001` / `40P01`: the transaction lost a serialization race and can be retried. */
export class SerializationFailureError extends PersistenceError {
  constructor(message: string, options: PersistenceErrorOptions = {}) {
    super(message, { ...options, code: options.code ?? SERIALIZATION_FAILURE });
  }
}

/** SQLSTATE class `08`, admin shutdown, or a Node network failure. */
export class ConnectionError extends PersistenceError {
  constructor(message: string, options: PersistenceErrorOptions = {}) {
    super(message, { ...options, code: options.code ?? CONNECTION_FAILURE });
  }
}

const ERROR_BY_CODE: Readonly<Record<string, PersistenceErrorConstructor>> = {
  [UNIQUE_VIOLATION]: UniqueConstraintViolationError,
  [FOREIGN_KEY_VIOLATION]: ForeignKeyViolationError,
  [NOT_NULL_VIOLATION]: NotNullViolationError,
  [CHECK_VIOLATION]: CheckConstraintViolationError,
  [SERIALIZATION_FAILURE]: SerializationFailureError,
  [DEADLOCK_DETECTED]: SerializationFailureError,
};

function readStringField(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  const candidate = (value as Record<string, unknown>)[key];

  return typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;
}

function readMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  return "Unknown persistence failure";
}

const MAX_CAUSE_DEPTH = 5;

function findDriverErrorSource(error: unknown): unknown {
  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (readStringField(current, "code") !== undefined) {
      return current;
    }

    if (typeof current !== "object" || current === null || !("cause" in current)) {
      break;
    }

    const next = (current as { cause?: unknown }).cause;

    if (next === undefined || next === null || next === current) {
      break;
    }

    current = next;
  }

  return error;
}

/** Converts any thrown value into a `PersistenceError` (already-typed errors pass through). */
export function toPersistenceError(error: unknown): PersistenceError {
  if (error instanceof PersistenceError) {
    return error;
  }

  const source = findDriverErrorSource(error);
  const code = readStringField(source, "code");
  const options: PersistenceErrorOptions = {
    code,
    constraint: readStringField(source, "constraint"),
    table: readStringField(source, "table"),
    detail: readStringField(source, "detail"),
    cause: error,
  };

  const message = readMessage(source);
  const ErrorClass = code ? ERROR_BY_CODE[code] : undefined;

  if (ErrorClass) {
    return new ErrorClass(message, options);
  }

  if (code && CONNECTION_CODES.has(code)) {
    return new ConnectionError(message, options);
  }

  return new PersistenceError(readMessage(error), options);
}

/** Runs a persistence operation and throws a `PersistenceError` on failure. */
export async function withPersistenceErrors<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toPersistenceError(error);
  }
}

export function isPersistenceError(error: unknown): error is PersistenceError {
  return error instanceof PersistenceError;
}

export function isUniqueConstraintViolation(
  error: unknown,
): error is UniqueConstraintViolationError {
  return error instanceof UniqueConstraintViolationError;
}

export function isForeignKeyViolation(error: unknown): error is ForeignKeyViolationError {
  return error instanceof ForeignKeyViolationError;
}
