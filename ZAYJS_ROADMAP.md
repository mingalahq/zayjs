# ZayJS Framework Roadmap

Strategic roadmap for evolving `zayjs-framework` from a production-hardened modular commerce monorepo into a widely adoptable, extensible headless commerce platform.

## Architecture Trajectory

```mermaid
flowchart LR
  classDef phase1 fill:#e0f2fe,stroke:#0284c7,stroke-width:1.5px,color:#0369a1,rx:6px,ry:6px;
  classDef phase2 fill:#ede9fe,stroke:#7c3aed,stroke-width:1.5px,color:#5b21b6,rx:6px,ry:6px;
  classDef phase3 fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#92400e,rx:6px,ry:6px;
  classDef phase4 fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#065f46,rx:6px,ry:6px;

  P1["<b>Phase 1: Developer Adoption</b><br/>create-zay-app CLI · Starter Template"]:::phase1
  P2["<b>Phase 2: Official Plugins</b><br/>S3/R2 · Stripe/SEA Pay · Resend · Search"]:::phase2
  P3["<b>Phase 3: Extensibility & i18n</b><br/>Admin UI Widgets · Multi-Language"]:::phase3
  P4["<b>Phase 4: Enterprise Ops</b><br/>Audit Log · Bulk/CSV · Playwright E2E"]:::phase4

  P1 --> P2 --> P3 --> P4
```

## Phase 1: Developer Adoption (`create-zay-app`)

Goal: Let any developer spin up a working ZayJS store in under 60 seconds without cloning the full monorepo.

- **Package**: `packages/create-app` (`npx create-zay-app <app-name>`)
- **Generated scaffold**:
  - `zay.config.ts` with typed `ZayConfig` (`server.port`, `corsOrigins`, `rateLimit.trustProxy`, `database.url`, optional `@zay/queue-bullmq` Redis plugin, and `modules/` wiring).
  - `.env.example` with PostgreSQL, auth secret, CORS, and optional Redis worker variables.
  - `src/index.ts` booting `createZayKernel` + `@hono/node-server` with graceful shutdown.
  - `src/scripts/migrate.ts` and `src/scripts/seed.ts` for one-command database setup.
  - `src/modules/` ready for `npx create-zay-module`.
- **Flags**: `--currency <code>`, `--port <port>`, `--redis`, `--force`, `-h | --help`.

## Phase 2: Official Production Plugins

Goal: Prove the `definePlugin` contract in real production deployments beyond local/manual defaults.

| Plugin | Capability | Priority |
| --- | --- | --- |
| `@zay/storage-s3` | S3 / Cloudflare R2 / MinIO object storage for multi-replica media uploads | High |
| `@zay/payment-stripe` | Stripe PaymentIntents, async webhook reconciliation, idempotent capture/refund | High |
| `@zay/payment-sea` | Regional Myanmar / SEA gateways (e.g. 2C2P, KBZPay, WavePay) | High |
| `@zay/notification-resend` | Transactional order, shipment, and auth emails via Resend / SMTP | Medium |
| `@zay/search-meilisearch` | Fast typo-tolerant faceted catalog search (plus PostgreSQL `tsvector` fallback) | Medium |

## Phase 3: Admin UI Extension Slots & Multi-Language (i18n)

Goal: Make Admin Console deeply extensible and support bilingual regional storefronts out of the box.

- **Admin UI Widgets (`@zay/admin-sdk`)**:
  - Named widget slots on core detail pages (`order.detail.after_payment`, `product.detail.sidebar`, `customer.detail.after_profile`, `dashboard.kpi_row`).
  - Plugins and custom modules inject contextual cards without forking core Admin pages.
- **First-Class Multi-Language (i18n)**:
  - Locale-aware translations (`?locale=my` / `Accept-Language`) for product titles, descriptions, categories, collections, and notification templates.
  - Typed locale helpers in `@zay/js-sdk` and Storefront locale switcher.

## Phase 4: Merchant Operations, Observability & Release

Goal: Harden day-two merchant operations and prepare public npm releases.

- **Staff Audit Log**: Persist actor, action, resource ID, and before/after diffs for price changes, refunds, role edits, API keys, and store settings.
- **Bulk Actions & CSV Exports**: Export orders, products, and customers; bulk publish/archive and bulk price updates in Admin.
- **Telemetry Hook**: Optional OpenTelemetry / Prometheus metrics adapter for HTTP latency, Saga step durations, and outbox queue depth.
- **Playwright E2E Suite**: Automated golden-path browser tests (Admin setup -> create product -> Storefront checkout -> Admin capture/fulfill/refund).
- **Public npm Release**: Publish `@zay/*` packages (`v0.1.0` / `v1.0.0`) with automated changesets and release notes.
