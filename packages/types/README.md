# `@zay/types`

Shared TypeScript contracts, DTOs, Zod validation schemas, error codes, provider interfaces, and plugin/module definitions for ZayJS.

## Overview

`@zay/types` is the foundation contract layer shared across `@zay/db`, `@zay/core`, `@zay/module-sdk`, `@zay/js-sdk`, `@zay/admin-sdk`, plugins, and frontend applications. It depends only on `zod` and contains zero database, HTTP, or framework runtime logic.

## Responsibilities

- **Canonical Error Codes**: `ZAY_ERROR_CODES` and `ZayErrorCode` for standardized API error envelopes across server, SDK, and UI.
- **Commerce DTOs & Zod Schemas**: Products, variants, price sets (`priceInputSchema`, `replaceVariantPricesSchema`), carts, orders, fulfillments, payments, promotions, inventory, regions, taxes, and RBAC.
- **Provider Interfaces**: `PaymentProvider`, `FulfillmentProvider`, `TaxProvider`, `StorageProvider`, `NotificationProvider`, and `SearchProvider`.
- **Extension Contracts**: Infrastructure plugins (`definePlugin`, `ZayPlugin`, `ZayPluginCompatibility`), custom business modules (`ZayModule`, `ModuleManifest`, `moduleManifestSchema`, `ModuleContext`), and `defineConfig`.

## Usage

```ts
import {
  definePlugin,
  priceInputSchema,
  ZAY_ERROR_CODES,
  type OrderDTO,
  type PaymentProvider,
} from "@zay/types";
```

## Development

```bash
pnpm --filter @zay/types build
pnpm --filter @zay/types typecheck
pnpm --filter @zay/types test
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/module-sdk`](../module-sdk/README.md)
- [`@zay/core`](../core/README.md)
- [`@zay/db`](../db/README.md)
- [`@zay/js-sdk`](../js-sdk/README.md)
