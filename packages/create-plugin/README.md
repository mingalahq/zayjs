# `create-zay-plugin`

CLI scaffolder for generating **official ZayCore and third-party infrastructure plugins** (`ZayPlugin`: storage, queues, email, payment, search, telemetry).

> **Building a business domain (e.g. Restaurant, Booking, Loyalty, Subscription)?**
> Use [`create-zay-module`](../create-module/README.md) and `@zay/module-sdk` instead. Custom business domains belong in **custom business modules**, not plugins.

## Overview

`create-zay-plugin` generates a standalone, publishable TypeScript plugin package containing:

- Backend Hono plugin entrypoint (`src/index.ts`) using `definePlugin` from `@zay/types` and `requireModulePermission` / `respond` from `@zay/module-sdk`
- Admin UI extension entrypoint (`src/admin.tsx`) using `defineAdminExtension` from `@zay/admin-sdk`
- `tsup` ESM + DTS build config (`tsup.config.ts`), strict `tsconfig.json`, starter Vitest suite (`tests/<slug>.test.ts`), and `AGENTS.md` guidelines

## Usage

```bash
npx create-zay-plugin zay-plugin-s3
cd s3
pnpm install && pnpm test && pnpm build
```

You can also scaffold a scoped third-party plugin into a custom directory:

```bash
npx create-zay-plugin @acme/zay-plugin-stripe ./plugins/stripe
```

Scoped and non-canonical package names automatically receive collision-safe runtime namespaces (for example, `@acme/zay-plugin-stripe` uses `acme-stripe` for routes, permissions, public config, and Admin widget IDs, and `zay-plugin-gift_card` adds a deterministic hash suffix so it never collides with `zay-plugin-gift-card`).

The CLI refuses to write into an existing non-empty directory. Re-run with `--force` to
overwrite generated files; unrelated files in that directory are left untouched:

```bash
npx create-zay-plugin zay-plugin-s3 --force
```

## Development

```bash
pnpm --filter create-zay-plugin build
pnpm --filter create-zay-plugin typecheck
pnpm --filter create-zay-plugin test
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/types`](../types/README.md)
- [`@zay/module-sdk`](../module-sdk/README.md)
- [`@zay/admin-sdk`](../admin-sdk/README.md)
