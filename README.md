<p align="center">
  <img src=".github/cover.png" alt="ZayJS Commerce Framework" width="100%" />
</p>

# ZayJS

**ZayJS** is a modular, headless TypeScript commerce framework built with Hono, Drizzle ORM, React 19, and Next.js 15. It pairs isolated domain modules, decoupled cross-module link pivots, Saga workflows, and role-based access control with an Admin Console and Storefront.

## System Overview

```mermaid
flowchart LR
  STORE["<b>Storefront</b><br/>Next.js 15 App"]:::entry
  ADMIN["<b>Admin Console</b><br/>Vite + React 19"]:::entry
  API["<b>Zay Server</b><br/>Hono HTTP Server"]:::ioc
  CORE["<b>Core Modules</b><br/>Saga Workflows & RBAC"]:::app
  DATA["<b>Data Layer</b><br/>Drizzle + Link Pivots"]:::data
  PG[("<b>PostgreSQL</b><br/>Isolated Domain Schemas")]:::db
  OUTBOX["<b>Event Outbox</b><br/>Signed Webhooks"]:::async

  STORE -->|"Store API"| API
  ADMIN -->|"Admin API"| API
  API -->|"Routes & Auth"| CORE
  CORE -->|"Repositories"| DATA
  DATA -->|"SQL & Pivots"| PG
  CORE -.->|"Domain Events"| OUTBOX

  classDef entry fill:#e0f2fe,stroke:#0284c7,stroke-width:1.5px,color:#0369a1,rx:6px,ry:6px;
  classDef ioc fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#92400e,rx:6px,ry:6px;
  classDef app fill:#ede9fe,stroke:#7c3aed,stroke-width:1.5px,color:#5b21b6,rx:6px,ry:6px;
  classDef data fill:#f1f5f9,stroke:#475569,stroke-width:1.5px,color:#1e293b,rx:6px,ry:6px;
  classDef db fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#9f1239,rx:6px,ry:6px;
  classDef async fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#065f46,rx:6px,ry:6px;
```

## Quick Start (Store Developers)

Use the official [ZayJS CLI](https://github.com/mingalahq/zayjs-cli) to create and run a standalone store workspace:

```bash
# 1. Install CLI
pnpm add -g github:mingalahq/zayjs-cli

# 2. Create a new store
zay new my-store
cd my-store

# 3. Set DATABASE_URL in .env, then migrate & seed
zay db migrate
pnpm db:seed

# 4. Start dev server (port 9000)
zay dev
```

Install external modules (e.g. `@zay/wishlist`) directly from GitHub, register them in `zay.config.ts`, and run `zay db migrate`:

```bash
pnpm --filter @zay/server add github:mingalahq/zayjs-wishlist
zay db migrate
```

## Ownership & Extension Model

- **ZayCore Foundation:** Owns the kernel, core commerce domains (`Products`, `Orders`, `Customers`, `Inventory`), `@zay/module-sdk`, and official infrastructure plugins (`@zay/queue-bullmq`).
- **Custom Business Modules (`ZayModule`):** Developers build business capabilities (Wishlist, Loyalty, Restaurant, Booking, Subscriptions) with `zay module create` and `@zay/module-sdk`. Private (`src/modules/*`) and public (`@org/*`) modules share the exact same runtime contract.
- **Infrastructure Plugins (`ZayPlugin`):** Swap storage, payment, notification, or queue adapters via `zay plugin create` and `definePlugin` from `@zay/types`.

```mermaid
flowchart LR
  ZAYCORE["<b>ZayCore Foundation</b><br/>Kernel, SDK & Core Domains"]:::ioc
  PLUGINS["<b>Infrastructure Plugins</b><br/>BullMQ (S3, Email, etc.)"]:::data
  RUNTIME["<b>ZayJS Runtime</b><br/>ModuleLoader & PluginLoader"]:::app
  PRIV["<b>Private Modules</b><br/>./src/modules/*"]:::entry
  PUB["<b>Public Modules</b><br/>@org/zay-module-*"]:::async

  ZAYCORE --> RUNTIME
  PLUGINS -->|"ZayPlugin (Infra)"| RUNTIME
  PRIV -->|"ZayModule (Business)"| RUNTIME
  PUB -->|"ZayModule (Business)"| RUNTIME

  classDef entry fill:#e0f2fe,stroke:#0284c7,stroke-width:1.5px,color:#0369a1,rx:6px,ry:6px;
  classDef ioc fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#92400e,rx:6px,ry:6px;
  classDef app fill:#ede9fe,stroke:#7c3aed,stroke-width:1.5px,color:#5b21b6,rx:6px,ry:6px;
  classDef data fill:#f1f5f9,stroke:#475569,stroke-width:1.5px,color:#1e293b,rx:6px,ry:6px;
  classDef async fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#065f46,rx:6px,ry:6px;
```

## Architecture Highlights

| Principle | How ZayJS Implements It |
| --- | --- |
| **Isolated Domains** | Each module owns its Drizzle tables, services, and repositories; cross-domain links use `defineLink(...)` pivots and `RemoteQueryEngine`. |
| **Saga Workflows** | Checkout, fulfillment, and refunds run as compensating workflows that roll back completed steps on failure. |
| **Security & Reliability** | Separate Admin/Storefront Better Auth sessions, RBAC permissions, `Idempotency-Key` support, rate limiting, SSRF-safe HMAC-SHA256 webhooks, and OpenAPI 3.1 (`GET /openapi.json`). |
| **Explicit Migrations** | `pnpm db:migrate` runs core Drizzle migrations and `runConfiguredModuleMigrations()` with PostgreSQL advisory locks and SHA-256 checksums — never automatic on server boot. |

## Workspace Packages

| Package | Responsibility | Main Technologies |
| --- | --- | --- |
| `@zay/config` | Environment loading, defaults, LAN and CORS helpers | TypeScript, Node.js ESM |
| `@zay/utils` | Currency, order, date, error, and structured logging (`zayLogger`) helpers | TypeScript, Intl |
| `@zay/types` | Shared DTOs, interfaces, and Zod validation schemas | TypeScript, Zod |
| `@zay/js-sdk` | Typed client for web, React Native, and server-side use | TypeScript, Fetch |
| `@zay/db` | Database schemas, link pivots, and repositories | Drizzle ORM, PostgreSQL |
| `@zay/core` | Kernel, commerce modules, workflows, RBAC, queues, and webhooks | Hono, Better Auth |
| `@zay/ui` | Shared accessible UI primitives and light/dark tokens | Base UI, Tailwind CSS v4 |
| `@zay/admin-sdk` | Admin slots, module/plugin extensions, and permission gates | React 19, TypeScript |
| `@zay/module-sdk` | Official SDK (`defineModule`, `respond`) for custom business modules | TypeScript, Zod |
| `@zay/queue-bullmq` | Optional Redis + BullMQ distributed queue, cron, cache, and rate limiter | BullMQ, ioredis |
| `@zay/server` | HTTP server runtime, static uploads, and module migration runner | Hono Node Server |
| `@zay/admin` | Merchant operations dashboard (light & dark mode) | Vite, React 19, TanStack Query |
| `@zay/storefront` | Customer-facing storefront (light & dark mode, guest order tracking) | Next.js 15 App Router |
| `@zay/docs` | Developer documentation site | Next.js 15, Fumadocs |

## Core Commerce Capabilities

| Domain | Included Capabilities |
| --- | --- |
| **Catalog & Pricing** | Products, variants, CSV operations, product types, images, collections, categories, price lists, promotions, and campaigns |
| **Inventory & Shipping** | Stock locations, inventory reservations, shipping zones, and fulfillments |
| **Checkout & Orders** | Carts, payment flows, tax regions, orders, draft orders, returns, refunds, and guest order tracking |
| **Platform & Security** | Regions, sales channels, API keys, RBAC, staff audit log, durable event outbox, and OpenAPI 3.1 |

## Monorepo Setup (Contributors)

### Prerequisites

- Node.js `>=22.0.0`, pnpm `>=8.0.0`, PostgreSQL `>=15` (CI tests against PostgreSQL 16)

### Install & Build

```bash
pnpm install
cp .env.example .env
pnpm build
pnpm db:migrate
pnpm db:seed
```

### Development Servers

```bash
pnpm dev:server      # API server (port 9000)
pnpm dev:admin       # Admin dashboard (port 5173)
pnpm dev:storefront  # Storefront (port 3000)
pnpm dev:docs        # Documentation site (port 3001)
```

## Testing & Verification

| Test Type | Naming Convention | Purpose |
| --- | --- | --- |
| **Unit** | `*.test.ts(x)` | Isolated business logic, utilities, and UI components |
| **Integration** | `*.integration.test.ts` | Database, repositories, auth, and module boundaries |
| **Workflow** | `*.workflow.test.ts` | Multi-step commerce flows and compensating rollbacks |

```bash
pnpm format:check  # Check formatting
pnpm lint          # Lint
pnpm check:imports # Check package boundaries
pnpm check:tests   # Check test layout
pnpm build         # Build workspace
pnpm typecheck     # Type-check workspace
pnpm test:all      # Run all tests
```

## Documentation

- [Coding Standards](./docs/CODING_STANDARDS.md) — Formatting, TypeScript rules, imports, and API response envelopes
- [Architecture](./docs/ARCHITECTURE.md) — Package boundaries, public vs. internal exports, and kernel lifecycle
- [Module Authoring](./docs/MODULE_AUTHORING.md) — Private and public modules, manifests, and project registration
- [CLI and Distribution](./docs/CLI_AND_DISTRIBUTION.md) — Official [zayjs-cli](https://github.com/mingalahq/zayjs-cli) GitHub installation and project scaffolding
- [Testing](./docs/TESTING.md) — Unit, workflow, and PostgreSQL integration test suites
- [Releasing](./docs/RELEASING.md) — Release checklist for tagging the framework and verifying the CLI

## License

See the [LICENSE](LICENSE) file.
