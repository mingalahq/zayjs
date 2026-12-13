# Zay Storefront (`@zay/storefront`)

Customer-facing e-commerce web application built with Next.js 15 App Router.

## Overview

`@zay/storefront` renders the product catalog, product detail views, shopping bag drawer, checkout flow, order confirmation, and customer account portal. All API interactions go through `@zay/js-sdk` using cookie-based customer sessions (`/auth/store/*`).

## Responsibilities

- Render SSR and dynamic storefront routes (`/`, `/products/[id]`, `/checkout`, `/orders/[id]`, `/account`).
- Manage cart, checkout, and customer profile/addresses via `@zay/js-sdk` and TanStack Query.
- Style pages with Tailwind CSS v4 and `@zay/ui` components.

## Features

- **Catalog & Search**: Collection filtering, product search, variant selection, and multi-currency price display.
- **Cart & Checkout**: Persistent cart drawer, shipping option selection, promo codes, payment session selection, and order confirmation.
- **Customer Account**: Sign-up, sign-in, password reset, profile editing, saved addresses, and order history.

## Development

```bash
# Start storefront dev server (port 3000)
pnpm --filter @zay/storefront dev

# Build production Next.js app
pnpm --filter @zay/storefront build

# Start production server
pnpm --filter @zay/storefront start

# Type-check
pnpm --filter @zay/storefront typecheck
```

### Environment Variables

- `ZAY_SERVER_URL` (server-only `@zay/server` base URL used by SSR and the `/api/zay/[...path]` Next.js proxy; defaults to `http://localhost:9000`)
- `ZAY_PUBLISHABLE_KEY` (optional server-only storefront publishable API key `pk_zay_*`, injected by SSR and `/api/zay/[...path]` when `server.requirePublishableKey` is enabled)
- `STOREFRONT_PORT` (optional, default `3000`)

### Vercel Deployment

Create a Vercel project with the Root Directory set to `apps/storefront`. The [`vercel.json`](./vercel.json) builds the app and its workspace dependencies from the monorepo root. Set `ZAY_SERVER_URL` (server-only) to your Render server URL in the Vercel project's Production environment.

After deployment, add the Storefront site's production origin to the server's `CORS_ORIGINS` on Render. Preview deployments require their origins to be allowed separately if they need to call the production API.

## Architecture Notes

- Uses `@source "../../../../packages/ui/src";` in `src/app/globals.css` so Tailwind CSS v4 includes `@zay/ui` utility classes.
- Organized by domain under `src/features/{catalog,cart,checkout,orders,account}`.

## Related Modules

- [Root README](../../README.md)
- [`@zay/ui`](../../packages/ui/README.md)
- [`@zay/js-sdk`](../../packages/js-sdk/README.md)
- [`@zay/server`](../server/README.md)
