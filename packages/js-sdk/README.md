# `@zay/js-sdk`

Typed HTTP client SDK for ZayJS Storefront, Admin Console, React Native, and server-to-server integrations.

## Overview

`@zay/js-sdk` wraps ZayJS HTTP endpoints with typed `.store`, `.admin`, and `.auth` namespaces, automatic `{ data }` envelope extraction, `Idempotency-Key` support on mutating requests, and pluggable authentication strategies.

## Responsibilities

- Expose typed resource namespaces for Store, Admin (catalog, orders, commerce, settings, platform), and Auth.
- Support browser cookie sessions (`mode: "cookie"`), mobile bearer tokens (`mode: "bearer"`, with separate `tokenStorage` and `adminTokenStorage`), and server API keys (`mode: "api-key"`).
- Normalize HTTP errors, 409 idempotency conflicts (`ZayApiError.isIdempotencyConflict`), and invalid JSON responses into structured `ZayApiError` instances.

## Usage

```ts
import { createZaySDK } from "@zay/js-sdk";

const sdk = createZaySDK({
  baseUrl: "http://localhost:9000",
  auth: { mode: "cookie" },
});

const { products } = await sdk.store.products.list();
```

## Development

```bash
pnpm --filter @zay/js-sdk build
pnpm --filter @zay/js-sdk typecheck
pnpm --filter @zay/js-sdk test
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/types`](../types/README.md)
- [`@zay/admin`](../../apps/admin/README.md)
- [`@zay/storefront`](../../apps/storefront/README.md)
