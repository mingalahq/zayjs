# ZayJS Architecture Guide

How packages, public APIs, and the runtime kernel fit together in `zayjs-framework`.

## System Overview

```mermaid
flowchart LR
  APPS["<b>Apps Layer</b><br/>server, admin, storefront, docs"]:::entry
  CORE["<b>@zay/core</b><br/>Kernel, Workflows, Routes"]:::app
  SDK["<b>@zay/module-sdk</b><br/>defineModule, respond"]:::ioc
  DB["<b>@zay/db</b><br/>Drizzle, Migrations, RemoteQuery"]:::data
  PG[("<b>PostgreSQL</b><br/>Relational Store")]:::db
  QUEUE["<b>@zay/queue-bullmq</b><br/>Optional Redis Queue"]:::async

  APPS -->|"Public API"| CORE
  APPS -->|"Contracts"| SDK
  CORE -->|"Internal Adapter"| DB
  DB -->|"SQL Queries"| PG
  CORE -.->|"Async Events"| QUEUE

  classDef entry fill:#e0f2fe,stroke:#0284c7,stroke-width:1.5px,color:#0369a1,rx:6px,ry:6px;
  classDef ioc fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#92400e,rx:6px,ry:6px;
  classDef app fill:#ede9fe,stroke:#7c3aed,stroke-width:1.5px,color:#5b21b6,rx:6px,ry:6px;
  classDef data fill:#f1f5f9,stroke:#475569,stroke-width:1.5px,color:#1e293b,rx:6px,ry:6px;
  classDef db fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#9f1239,rx:6px,ry:6px;
  classDef async fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#065f46,rx:6px,ry:6px;
```

## Package Layers

- **Foundation** (`@zay/config`, `@zay/utils`, `@zay/types`, `@zay/ui`) — Leaf packages with zero `@zay/*` dependencies.
- **SDK** (`@zay/module-sdk`, `@zay/admin-sdk`, `@zay/js-sdk`) — Stable contracts for modules, admin extensions, and clients.
- **Persistence** (`@zay/db`) — Drizzle schemas, repositories, migrations, link pivots, and `RemoteQueryEngine`.
- **Kernel** (`@zay/core`) — Core commerce modules, Saga workflows, RBAC, and route factories.
- **Plugins** (`@zay/queue-bullmq`, custom modules) — Depend only on `@zay/types`, `@zay/module-sdk`, and `@zay/admin-sdk`.
- **Apps** (`@zay/server`, `@zay/admin`, `@zay/storefront`, `@zay/docs`) — Runtime entry points consuming public exports.

## Public vs. Internal

- `@zay/core` exports `createZayKernel`, `ZayKernel`, and `ZayKernelOptions`. Internals live under `@zay/core/internal`.
- `@zay/db` exports `createDbClient`, `ZayDbClient`, `ZayDbPoolOptions`, and persistence error classes. Schemas and repositories live under `@zay/db/internal`.
- Plugins and custom modules must never import `@zay/core`, `@zay/db`, or any `/internal` subpath.

## Kernel Lifecycle

1. `createZayKernel(config, options)` initializes the database, event bus, queue adapter, workflows, RBAC, and three isolated Hono apps (`app`, `adminApp`, `storeApp`).
2. `PluginLoader` and `ModuleLoader` read `zay.config.ts`, validate manifests, workspace containment / npm specifiers, and `manifest.compatibility` (`core` / `sdk`), then pass scoped security facades (`extension-security.ts`) for RBAC, providers, events, cron, and public config.
3. `@zay/server` pre-mounts `/kernel`, `/health`, `/openapi.json`, `/auth/*`, `/admin/*`, and `/store/*` using `respond.*` envelopes; core routes are reserved and extension admin routes fail closed (`401`).
4. `kernel.shutdown()` drains workers, stops cron jobs, and runs module/plugin teardown hooks in reverse order.

## Boundary Enforcement

```bash
pnpm check:imports
```

Verifies dependency direction, the `/internal` allowlist, zero deep `src/` or `dist/` imports, and valid `package.json` exports.
