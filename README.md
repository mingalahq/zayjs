<p align="center">
  <img src=".github/cover.png" alt="ZayJS Commerce Framework" width="100%" />
</p>

# ZayJS

**ZayJS** is a modular, headless commerce framework built with TypeScript. It is designed around isolated domain modules, decoupled cross-module links, Saga workflows, role-based access control, and shared UI foundations.

It provides a foundation for building commerce backends, merchant dashboards, and customer-facing storefronts.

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

## Architecture Principles

- **Isolated domains:** Each commerce domain owns its schema, services, and repositories.
- **Decoupled relationships:** Cross-domain relationships are represented by link pivots rather than direct foreign-key dependencies between modules.
- **Remote data access:** Cross-module data is accessed through the remote query layer instead of importing another module's database tables.
- **Compensating workflows:** Multi-step operations use Saga workflows with compensating actions to handle failures.
- **Provider-based integrations:** External services such as payments, fulfillment, tax, storage, and notifications are connected through provider interfaces.
- **Explicit access control:** Admin and storefront access are separated and protected through authentication and permission checks.
- **Extensible by design:** ZayCore maintains core commerce domains and official infrastructure plugins (`ZayPlugin`), while developers build business capabilities as private or public custom modules (`ZayModule`) via `@zay/module-sdk`.

## Ownership & Extension Model

ZayJS separates platform foundation from merchant and developer business logic:

- **ZayCore Team** owns the runtime kernel, core commerce modules (`Products`, `Orders`, `Customers`, `Inventory`), `@zay/module-sdk`, and official infrastructure plugins (currently `@zay/queue-bullmq`; planned: `@zay/storage-s3`, `@zay/notify-email`).
- **ZayJS Developers** build **custom business modules** (`Restaurant`, `Booking`, `Loyalty`, `Subscription`, `School`, `Rental`) using `@zay/module-sdk` and `create-zay-module`. Private and public modules use the exact same runtime contract.

```mermaid
flowchart LR
  ZAYCORE["<b>ZayCore Foundation</b><br/>Kernel, SDK & Core Domains"]:::ioc
  PLUGINS["<b>Official Plugins</b><br/>BullMQ (S3, Email planned)"]:::data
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

## Workspace Packages

| Package | Responsibility | Main Technologies |
|---|---|---|
| `@zay/config` | Environment loading, defaults, LAN and CORS helpers | TypeScript, Node.js ESM |
| `@zay/utils` | Isomorphic currency, order, date, and error utilities | TypeScript, Intl |
| `@zay/types` | Shared DTOs, interfaces, and validation schemas | TypeScript, Zod |
| `@zay/js-sdk` | Typed client for web, React Native, and server-side use | TypeScript, Fetch |
| `@zay/db` | Database schemas, link pivots, and repositories | Drizzle ORM, PostgreSQL |
| `@zay/core` | Commerce modules, workflows, RBAC, queues, and webhooks | Hono, Better Auth |
| `@zay/ui` | Shared accessible UI primitives | Base UI, Tailwind CSS v4 |
| `@zay/admin-sdk` | Admin slots, module/plugin extensions, and permission gates | React 19, TypeScript |
| `@zay/module-sdk` | Official SDK (`defineModule`, `respond`) for custom business modules | TypeScript, Zod |
| `create-zay-app` | Starter CLI for scaffolding standalone ZayJS store apps | Node.js ESM |
| `create-zay-module` | Developer CLI for scaffolding private or public custom business modules | Node.js ESM |
| `create-zay-plugin` | ZayCore CLI for scaffolding official infrastructure plugins | Node.js ESM |
| `@zay/queue-bullmq` | Optional distributed queue and rate-limiting integration | BullMQ, ioredis |
| `@zay/server` | HTTP server runtime and static upload serving | Hono Node Server |
| `@zay/admin` | Merchant operations dashboard | Vite, React 19, React Router, TanStack Query |
| `@zay/storefront` | Customer-facing storefront application | Next.js 15 App Router |
| `@zay/docs` | Developer documentation site | Next.js 15, Fumadocs |

## Core Commerce Capabilities

| Domain | Included Capabilities |
|---|---|
| **Catalog & Pricing** | Products, variants, CSV operations, product types and tags, multiple images, collections, price lists, promotions, and campaigns |
| **Inventory & Shipping** | Stock locations, inventory reservations, shipping zones, and fulfillments |
| **Checkout & Orders** | Carts, payment flows, tax regions, orders, draft orders, and order edits |
| **Platform & Security** | Regions, sales channels, API keys, RBAC, staff audit log, durable event outbox, and OpenAPI 3.1 |

## Key Features

### Modular Commerce

Commerce capabilities are organized into domain modules such as catalog, inventory, checkout, orders, and regions. Each module owns its data and business logic.

### Decoupled Domain Relationships

Modules are connected through `defineLink(...)` pivots and queried through `RemoteQueryEngine`. This keeps database ownership within each domain and avoids direct cross-module table dependencies.

### Saga Workflows

Multi-step operations such as checkout, refunds, and fulfillment are coordinated through workflows. When a step fails, completed steps can run their registered compensating actions in reverse order.

### Security and API Reliability

The platform isolates Admin and Storefront Better Auth sessions, enforces role-based permissions (with immutable system roles), isolates custom modules and plugins behind scoped security facades, and provides rate limiting plus `Idempotency-Key` handling. Webhook delivery uses SSRF guards, a durable outbox, and HMAC-SHA256 signatures, with optional BullMQ distributed queues.

### API Contract

The server exposes an OpenAPI 3.1 schema at `GET /openapi.json`, along with `/health` and `/health/ready` endpoints.

## Getting Started

### Prerequisites

- Node.js 22 or later
- pnpm 8 or later
- PostgreSQL 15 or later (CI tests against PostgreSQL 16)

### Installation

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Create your local environment file
cp .env.example .env

# 3. Run database migrations and seed the demo catalog
pnpm db:migrate
pnpm db:seed

# 4. Build workspace packages and applications
pnpm build
```

Configure the required database connection and other environment variables in `.env` before running migrations.

### Development Servers

Run each application in a separate terminal:

```bash
# API server (port 9000)
pnpm --filter @zay/server dev

# Admin dashboard (port 5173)
pnpm --filter @zay/admin dev

# Storefront (port 3000)
pnpm --filter @zay/storefront dev
```

## Testing and Verification

ZayJS uses Vitest for automated tests. Tests are organized by the behavior and system boundary they verify.

| Test Type | Naming Convention | Purpose |
|---|---|---|
| **Unit** | `*.test.ts(x)` | Verify isolated business logic, utilities, and UI components |
| **Integration** | `*.integration.test.ts` | Verify interactions with the database, repositories, and module boundaries |
| **Workflow** | `*.workflow.test.ts` | Verify multi-step commerce flows, failure handling, and compensating actions |

Run the repository verification commands from the workspace root:

```bash
pnpm format:check  # Biome formatting check
pnpm lint          # Biome lint (0 errors, 0 warnings)
pnpm check:imports # Package & /internal boundary checks
pnpm check:tests   # Test suite structure checks
pnpm build         # Build packages, plugins, and applications
pnpm typecheck     # Type-check workspace projects
pnpm test:all      # Run unit, integration, and workflow tests
```

A bug fix should include a regression test where practical. Changes to workflows should cover both successful execution and relevant failure/compensation paths.

## Documentation

- [Coding Standards](./docs/CODING_STANDARDS.md) — Formatting, TypeScript rules, imports, and API response envelopes
- [Architecture](./docs/ARCHITECTURE.md) — Package boundaries, public vs. internal exports, and kernel lifecycle
- [Module Authoring](./docs/MODULE_AUTHORING.md) — Private and public modules, manifests, and project registration
- [CLI and Distribution](./docs/CLI_AND_DISTRIBUTION.md) — Official [zayjs-cli](https://github.com/mingalahq/zayjs-cli) GitHub installation and project scaffolding
- [Testing](./docs/TESTING.md) — Unit, workflow, and PostgreSQL integration test suites
- [Releasing](./docs/RELEASING.md) — Release checklist for tagging the framework and verifying the CLI

## Project Status

ZayJS is an actively developed framework. Review the repository, documentation, and current test results before using it as the foundation for a production commerce deployment.

## Contributing

Contributions, issue reports, and thoughtful technical feedback are welcome. For substantial changes, open an issue first to discuss the proposed design and its impact on the framework's architecture.

Please keep changes consistent with the project's domain boundaries, package responsibilities, and testing conventions.

## License

See the [LICENSE](LICENSE) file.
