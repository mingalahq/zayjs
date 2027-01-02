# Zay Admin (`@zay/admin`)

Merchant operations dashboard for managing ZayJS stores.

## Overview

`@zay/admin` is a single-page React 19 application built with Vite, React Router, TanStack Query, React Hook Form, and Tailwind CSS v4. It connects to `@zay/server` exclusively through `@zay/js-sdk` and renders shared UI primitives from `@zay/ui`.

## Responsibilities

- Provide merchant UI for catalog, pricing, promotions, inventory, orders, fulfillments, customers, and store settings.
- Enforce client-side route and action visibility using `@/shared/rbac` RBAC permissions.
- Auto-discover and mount Admin extensions from installed plugins via `virtual:zay-admin-extensions`.
- Keep all HTTP calls routed through `@zay/js-sdk` (no raw `fetch()` in feature modules).

## Features

- **Auth & Onboarding**: First-admin setup, sign-in, password reset, team invites, and onboarding checklist.
- **Catalog & Pricing**: Products, variants, collections, categories, price lists, promotions, and campaigns.
- **Orders & Inventory**: Order timelines, split fulfillments, shipments, refunds, draft orders, and warehouse stock levels.
- **Platform & Settings**: Regions, tax rates, shipping options, sales channels, API keys, roles, webhooks, and workflow runs.

## Development

```bash
# Start Vite dev server (default port 5173)
pnpm --filter @zay/admin dev

# Build production bundle
pnpm --filter @zay/admin build

# Preview production build
pnpm --filter @zay/admin preview

# Type-check
pnpm --filter @zay/admin typecheck
```

### Environment Variables

- `ADMIN_PORT` (optional, default `5173`)
- `ZAY_SERVER_URL` (optional explicit API base URL; defaults to `@zay/config` LAN/localhost resolution)

### Vercel Deployment

Create a Vercel project with the Root Directory set to `apps/admin`. The [`vercel.json`](./vercel.json) builds the app and its workspace dependencies from the monorepo root and configures SPA route fallback. Set `ZAY_SERVER_URL` to the public Render server URL in the Vercel project's Production environment.

After deployment, add the Admin site's production origin to the server's `CORS_ORIGINS` on Render. Preview deployments require their origins to be allowed separately if they need to call the production API.

## Architecture Notes

- Uses `@source "../../../packages/ui/src";` in Tailwind CSS v4 so `@zay/ui` utility classes are included in the build.
- Features follow `src/features/<domain>/{api,schemas,hooks,components,pages}` separation.

## Related Modules

- [Root README](../../README.md)
- [`@zay/ui`](../../packages/ui/README.md)
- [`@zay/js-sdk`](../../packages/js-sdk/README.md)
- [`@zay/server`](../server/README.md)
