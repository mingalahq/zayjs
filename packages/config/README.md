# `@zay/config`

Centralized environment configuration, default ports, CORS, and origin resolution for ZayJS.

## Overview

`@zay/config` loads and validates runtime environment variables (`loadEnv`), defines default ports (`PORTS`) and browser-safe UI fallback constants (`STOREFRONT_DEFAULTS`, `ADMIN_DEFAULTS`), and resolves CORS and Better Auth trusted origins across localhost and private LAN networks.

## Responsibilities

- Parse and validate server environment variables (`NODE_ENV`, `PORT`, `DATABASE_URL`, `REDIS_URL`, `WORKER_MODE`, `AUTH_URL`, `AUTH_SECRET`, `CORS_ORIGINS`, `ALLOW_LAN_ORIGINS`), throwing `ConfigValidationError` on invalid `NODE_ENV`, missing production `DATABASE_URL`, or missing/weak (`< 32` chars) production `AUTH_SECRET`.
- Resolve client API URLs for browser, LAN, and SSR contexts via the browser-safe `@zay/config/client` entry point.
- Enforce production origin lockdown (private LAN origins are only auto-allowed outside production, and unset `CORS_ORIGINS` defaults to `[]` in production).

## Usage

```ts
import { ConfigValidationError, loadEnv, resolveCorsOrigin } from "@zay/config";
import { resolveClientApiUrl } from "@zay/config/client";

const env = loadEnv();
const apiUrl = resolveClientApiUrl(process.env.NEXT_PUBLIC_ZAY_SERVER_URL);
```

## Development

```bash
pnpm --filter @zay/config build
pnpm --filter @zay/config typecheck
pnpm --filter @zay/config test
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/server`](../../apps/server/README.md)
- [`@zay/core`](../core/README.md)
