# Zay Server (`@zay/server`)

Hono HTTP runtime and worker entrypoint for the ZayJS commerce backend.

## Overview

`@zay/server` boots `@zay/core`'s commerce kernel (`createZayKernel`), connects to PostgreSQL via `@zay/db`, loads plugins from `zay.config.ts`, applies CORS/LAN rules from `@zay/config`, and serves `/store/*`, `/admin/*`, `/auth/*`, `/openapi.json`, `/health`, and local uploaded assets.

## Responsibilities

- Initialize the PostgreSQL database client (`createDbClient`) and `ZayKernel`.
- Configure HTTP CORS and trusted origins using `@zay/config`.
- Serve local disk uploads when using the default `LocalDiskStorageProvider`.
- Start the Node.js HTTP server via `@hono/node-server`.

## Features

- **Store, Admin & Auth APIs**: Mounts all routes provided by `@zay/core` and registered plugins.
- **OpenAPI & Health Probes**: Exposes `/openapi.json`, `/health`, and `/health/ready`.
- **Horizontal Scale Support**: Respects `WORKER_MODE` (`all | web | worker`) when `@zay/queue-bullmq` is enabled.

## Development

The server's local dev command loads the repository-root `.env`.

```bash
# Apply migrations using the repository-root .env
pnpm db:migrate

# Start dev server (default port 9000)
pnpm --filter @zay/server dev

# Build and run production server
pnpm --filter @zay/server build
pnpm --filter @zay/server start

# Type-check
pnpm --filter @zay/server typecheck
```

`pnpm db:seed` adds demo catalog/customer data and a development publishable key. Only run it against a development database, not production.

### Render

The repository-root [`render.yaml`](../../render.yaml) defines the server Web Service. Set the Render Root Directory to the repository root. The build command installs development dependencies (required for `tsup`) and builds with `pnpm build:server`; the service starts with `pnpm --filter @zay/server start` and uses `/health/ready` as its health check.

Set `DATABASE_URL` to a PostgreSQL connection string, `AUTH_URL` to the service's public HTTPS URL, and `CORS_ORIGINS` to the comma-separated public origins for the Admin and Storefront apps. Render generates `AUTH_SECRET` from the Blueprint. The paid Render Web Service runs `pnpm db:migrate` before each deployment; if a migration fails, Render stops that deployment.

In production, auth cookies use `SameSite=None; Secure` to support cross-site Vercel-to-Render requests. Browser privacy settings may still block third-party cookies; using Admin, Storefront, and API custom domains under the same registrable domain is the most reliable deployment.

Render's filesystem is ephemeral by default. Configure persistent storage or an external storage provider before relying on local uploads across deployments.

### Environment Variables

- `DATABASE_URL` (required PostgreSQL connection string; must be set explicitly in production)
- `AUTH_SECRET` (required in production, at least 32 characters)
- `AUTH_URL` (default `http://localhost:<PORT>`)
- `PORT` (default `9000`)
- `REDIS_URL` (optional, for `@zay/queue-bullmq`)
- `WORKER_MODE` (`all | web | worker`, default `all`; controls background workers only, every role still serves the HTTP API)
- `STORAGE_DIR` (default `./uploads`)
- `CORS_ORIGINS` / `ALLOW_LAN_ORIGINS` (in production an empty `CORS_ORIGINS` allows no cross-origin browser clients; the server logs a warning)

The server reads the repository-root `.env` in development (`pnpm --filter @zay/server dev`). The production `start` script does not load any `.env` file, so provide variables through the environment.

### Shutdown

On `SIGINT`/`SIGTERM` the server stops accepting connections, drains in-flight requests (10s), stops the kernel, then closes the database pool. A second signal, or exceeding 25s, force-exits. Server errors, unhandled rejections, and uncaught exceptions use the same path with exit code 1.

### Uploads

`/uploads/*` serves files from `STORAGE_DIR` with path-traversal, symlink-escape, and hidden-file protection, `nosniff`, a sandboxing CSP, `ETag`/conditional GET, and streamed responses.

## Related Modules

- [Root README](../../README.md)
- [`@zay/core`](../../packages/core/README.md)
- [`@zay/db`](../../packages/db/README.md)
- [`@zay/config`](../../packages/config/README.md)
