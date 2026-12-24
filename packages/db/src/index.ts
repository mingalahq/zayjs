/**
 * Public & Developer API for `@zay/db`.
 *
 * Exposes PostgreSQL client bootstrap, prefixed entity ID generation,
 * cross-module `defineLink` declarations, and stable persistence error classes.
 * Concrete Drizzle table schemas and `Postgres*Repository` implementations
 * live under `@zay/db/internal` for framework-internal use by `@zay/core`.
 */
export {
  createDbClient,
  type ZayDbClient,
  type ZayDbPoolOptions,
  type ZayQueryClient,
  type ZayQueryExecutor,
} from "./client.js";
export {
  CheckConstraintViolationError,
  ConnectionError,
  ForeignKeyViolationError,
  isForeignKeyViolation,
  isPersistenceError,
  isUniqueConstraintViolation,
  NotNullViolationError,
  PersistenceError,
  type PersistenceErrorOptions,
  SerializationFailureError,
  toPersistenceError,
  UniqueConstraintViolationError,
  withPersistenceErrors,
} from "./errors.js";
export { generateEntityId } from "./id.js";
export { defineLink, getLinkTableName } from "./links/define-link.js";
export {
  AmbiguousLinkError,
  DuplicateLinkRegistrationError,
  type LinkStore,
} from "./links/link-registry.js";
export {
  AmbiguousEntityError,
  RemoteQueryFilterError,
  RemoteQueryLimitError,
} from "./links/remote-query.js";
export {
  type CoreMigrationOptions,
  getCoreMigrationsFolder,
  runCoreMigrations,
} from "./migrate.js";
export { InsufficientInventoryError } from "./repositories/inventory.repository.js";
