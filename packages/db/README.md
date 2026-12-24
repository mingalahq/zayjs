# `@zay/db`

PostgreSQL persistence layer for ZayJS built on Drizzle ORM.

## Overview

`@zay/db` owns all isolated domain database schemas, Drizzle migrations, PostgreSQL repositories, cross-module pivot links (`defineLink`), and `RemoteQueryEngine` graph traversal.

## Package Layout

| Path                                        | Responsibility                                            |
| ------------------------------------------- | --------------------------------------------------------- |
| `src/client.ts`                             | `createDbClient` pool bootstrap and query facade          |
| `src/errors.ts`                             | Typed persistence error hierarchy and driver-code mapping |
| `src/schemas/`                              | Isolated Drizzle `pgTable` definitions per domain         |
| `src/repositories/`                         | `Postgres*Repository` implementations per domain          |
| `src/links/link-registry.ts`                | `defineLink` registration and pivot lookups               |
| `src/links/remote-query.ts`                 | Public `createRemoteQuery` entry point                    |
| `src/links/remote-query-tree.ts`            | Link-tree building, limits, and limit errors              |
| `src/links/remote-query-entities.ts`        | Adapter registration and `module.entity` resolution       |
| `src/links/remote-query-engine.ts`          | Traversal, filtering, projection, and pagination          |
| `src/links/remote-query-filters.ts`         | Pure filter, sort, and projection primitives              |
| `src/links/drizzle-remote-query-adapter.ts` | Drizzle-backed `RemoteQueryAdapter`                       |

## Public vs. Internal API

- **`@zay/db` (Public API)**: `createDbClient` (with `ZayDbPoolOptions` and safe pool error handling), `generateEntityId`, `defineLink`, `getLinkTableName`, the persistence error hierarchy, and the link-registry errors (`AmbiguousLinkError`, `DuplicateLinkRegistrationError`, `AmbiguousEntityError`, `RemoteQueryFilterError`, `RemoteQueryLimitError`, `InsufficientInventoryError`).
- **`@zay/db/internal` (Internal API)**: Drizzle `pgTable` schemas, 23 `Postgres*Repository` classes, `PostgresLinkStore`, `DrizzleRemoteQueryAdapter`, `LinkRegistry`, and `RemoteQueryEngine`. Reserved strictly for `@zay/core` and database tests (enforced by `pnpm check:imports`).

## Persistence Errors

Driver failures are normalised through `toPersistenceError` so callers branch on a class instead of parsing PostgreSQL messages.

| Error class                      | Trigger                                                                 |
| -------------------------------- | ----------------------------------------------------------------------- |
| `PersistenceError`               | Base class and fallback (`code: "PERSISTENCE_ERROR"`)                   |
| `UniqueConstraintViolationError` | SQLSTATE `23505` — duplicate value                                      |
| `ForeignKeyViolationError`       | SQLSTATE `23503` — missing referenced row                               |
| `NotNullViolationError`          | SQLSTATE `23502` — null in a `NOT NULL` column                          |
| `CheckConstraintViolationError`  | SQLSTATE `23514` — rejected `CHECK` constraint                          |
| `SerializationFailureError`      | SQLSTATE `40001` / `40P01` — retryable transaction race                 |
| `ConnectionError`                | SQLSTATE class `08`, admin shutdown (`57P0x`), or network `errno` codes |

Every error carries the original SQLSTATE or network `code`, plus `constraint`, `table`, `detail`, and the driver error as `cause` when the driver reports them.

```ts
import { isUniqueConstraintViolation, withPersistenceErrors } from "@zay/db";

try {
  await promotionRepository.create(input);
} catch (error) {
  if (isUniqueConstraintViolation(error)) {
    return respond.error(c, {
      status: 409,
      code: "CONFLICT",
      message: "A promotion with this code already exists",
    });
  }
  throw error;
}

// Or normalise at the repository write boundary:
return withPersistenceErrors(async () => db.insert(...).returning());
```

`createDbClient().pool.query`, `pool.exec`, and `pool.connect` normalise driver failures automatically. Drizzle `db` calls still surface raw driver errors, so conflict-prone writes are wrapped at the repository boundary in the promotion, product, catalog-taxonomy, inventory, customer, user-invite, campaign, order-lifecycle, and platform repositories. Domain rules such as `InsufficientInventoryError` stay outside this hierarchy because they are business outcomes, not driver failures.

Repository errors surface through `@zay/core` as `409 CONFLICT` (`UniqueConstraintViolationError`) and `422 INVALID_REFERENCE` (`ForeignKeyViolationError`) without leaking constraint, table, or SQL detail.

Guard helpers: `isPersistenceError`, `isUniqueConstraintViolation`, `isForeignKeyViolation`.

## Cross-module Reads (RemoteQuery)

```ts
const products = await remoteQuery.graph({
  entity: "product",
  links: ["variants.price_set", { path: "sales_channels", fields: ["id", "name"] }],
  filters: { status: "published" },
  pagination: { limit: 20 },
});
```

`RemoteQueryEngine` enforces `maxDepth`, `maxLimit`, `maxLinkBranches`, and `maxLinkedRecords` (defaults `5` / `200` / `15` / `10000`) and throws `RemoteQueryLimitError` when a request exceeds them. Queries that cannot run in SQL scan at most `maxLimit * 10` root records and throw the same error beyond that.

Adapters are keyed by `module.entity`. A bare entity name works while one module owns it and throws `AmbiguousEntityError` otherwise. Unknown fields and unsupported operators throw `RemoteQueryFilterError`.

## Shipment Stock

`PostgresInventoryRepository.commitShipment()` and `restoreShipment()` record each shipment in `inventory_shipment_commitment`, so stock is committed and restored at most once per shipment, even under concurrent calls. The ledger stores the units actually removed, which keeps backorder restores accurate. `restockLevel()` adds returned units atomically, creating or reactivating the level when needed.

## Usage

```ts
import { createDbClient, defineLink } from "@zay/db";

const client = createDbClient(process.env.DATABASE_URL!, undefined, {
  max: 20,
  idleTimeoutMillis: 30_000,
  onPoolError: (error) => logger.error("postgres pool error", { error }),
});

const productChannelLink = defineLink(
  { module: "product", entity: "product" },
  { module: "sales_channel", entity: "sales_channel" },
);
```

## Development

```bash
pnpm --filter @zay/db build
pnpm --filter @zay/db typecheck
pnpm --filter @zay/db test
pnpm --filter @zay/db test:unit
pnpm --filter @zay/db test:integration

# Drizzle schema & migrations
pnpm --filter @zay/db db:generate
pnpm --filter @zay/db db:migrate
pnpm --filter @zay/db db:seed
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/core`](../core/README.md)
- [`@zay/types`](../types/README.md)
