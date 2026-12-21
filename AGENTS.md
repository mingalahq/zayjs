# ZayJS Engineering Constitution

This document defines the mandatory architectural, engineering, testing, and contribution standards for ZayJS.

ZayJS is an open-source, modular, headless commerce framework. Every human contributor and AI coding agent MUST follow these standards when creating, modifying, reviewing, or maintaining code.

These rules take precedence over individual implementation preferences.

The goal is to build a reliable, extensible, maintainable, production-oriented commerce foundation.

---

# 1. Core Engineering Principles

## 1.1 Foundation Thinking

- ZayJS is a foundation commerce framework, not a single-store application.
- Design features to support different currencies, regions, locales, devices, network environments, and plugins.
- Never introduce unnecessary assumptions about a particular merchant, country, currency, or deployment environment.
- Avoid hardcoded business rules when they should be configurable.
- Keep configuration in `@zay/config` and pure runtime helpers in `@zay/utils`.

## 1.2 Architecture Before Implementation

Before implementing a feature:

1. Understand the existing architecture.
2. Identify the responsible package and domain module.
3. Check existing interfaces, services, repositories, and workflows.
4. Reuse existing abstractions where appropriate.
5. Consider module boundaries and dependency direction.
6. Identify required tests before implementation.
7. Implement the smallest maintainable solution.

Do not introduce new architectural patterns when an existing project convention already solves the problem.

## 1.3 Maintainability

- Prefer simple, explicit, readable code.
- Avoid unnecessary abstractions and premature optimization.
- Avoid duplicated business logic.
- Keep functions and modules focused on one responsibility.
- Use meaningful names.
- Handle errors explicitly.
- Avoid hidden side effects.
- Do not introduce breaking changes without justification.
- Preserve public API compatibility whenever possible.

---

# 2. Domain Architecture

## 2.1 Domain Isolation

- Each commerce domain must have its own schema file under `packages/db/src/schemas/<module>.ts`.
- Each core domain must have its own service folder under `packages/core/src/modules/<module>/`.
- Domain services must not directly import another domain's Drizzle tables.
- Domain services must not perform direct cross-module SQL joins.
- Cross-module relationships must use `defineLink(...)`.
- Cross-module reads must use `remoteQuery.graph(...)`.
- Keep domain ownership and responsibilities explicit.

## 2.2 Database Ownership

- `@zay/db` owns database schemas, migrations, repositories, links, and database access infrastructure.
- Domain business rules belong in `@zay/core`.
- Do not place business logic inside database schema definitions.
- All schema changes must include appropriate migrations.
- Preserve migration history.
- Never silently modify an already released migration.
- Consider existing production data when changing schemas.

## 2.3 Saga Workflow Architecture

All multi-step business state mutations must use the existing ZayJS `WorkflowEngine`.

Examples include:

- Cart completion
- Order creation
- Payment processing
- Refunds
- Fulfillment
- Product creation
- Inventory operations involving multiple steps

Requirements:

- Use `createWorkflow(...)` and `createStep(...)`.
- Every mutating step must provide appropriate compensation.
- Use `stepResponse(output, compensateInput)` where applicable.
- Execute compensations in reverse order.
- Define workflow failure behavior explicitly.
- Support retries and idempotency where appropriate.
- Preserve workflow state consistently.
- Expose the existing workflow extension hooks.

Never bypass the `WorkflowEngine` for multi-step business mutations without a documented architectural justification.

---

# 3. Package Boundaries

## 3.1 Package Responsibilities

- `@zay/config`: environment loading, defaults, configuration, CORS, origin matching, and URL resolution.
- `@zay/utils`: reusable pure utility functions.
- `@zay/types`: DTOs, interfaces, types, and Zod schemas.
- `@zay/db`: database schemas, repositories, migrations, links, and remote queries.
- `@zay/core`: business logic, kernel, services, workflows, authentication, RBAC, and event infrastructure.
- `@zay/js-sdk`: typed API clients.
- `@zay/admin-sdk`: admin extension and permission interfaces.
- `@zay/module-sdk`: official SDK (`defineModule`, `ModuleContext`, `respond`, manifest/config validation) for private and public custom business modules.
- `@zay/ui`: shared UI primitives.
- `create-zay-module`: developer CLI for scaffolding custom business modules.
- `create-zay-plugin`: ZayCore CLI for scaffolding official infrastructure plugins.

## 3.1.1 Ownership & Extension Model

- **ZayCore** owns the framework, core packages, core commerce domains, and official infrastructure plugins (`ZayPlugin`, currently `@zay/queue-bullmq`; planned: `@zay/storage-s3`, `@zay/notify-email`).
- **Developers** build **custom business modules** (`ZayModule` via `@zay/module-sdk`) — never competing custom plugin systems. Private and public modules use the exact same runtime contract.
- Custom modules execute as **trusted server-side Node.js code** (no JS VM sandbox). They own their own `mod_<slug>_*` tables with runtime `validateModuleSqlScope` guardrails and explicit auditable migrations; never silently run arbitrary third-party migrations at normal startup, and never treat `ModuleLoader` as a multi-tenant untrusted code sandbox.

Do not move responsibilities between packages without understanding the architectural consequences.

## 3.2 Dependency & API Boundaries (Enforced by `pnpm check:imports`)

- Avoid circular dependencies across `packages/`, `plugins/`, and `apps/`.
- Do not import application-specific code into foundation packages.
- Keep vendor SDKs out of `@zay/core`.
- Third-party integrations must be independent plugins depending only on `@zay/types`, `@zay/module-sdk`, and `@zay/admin-sdk` (never `@zay/core` or `@zay/db/internal`).
- Leaf packages (`@zay/types`, `@zay/config`, `@zay/utils`, `@zay/ui`) must have zero `@zay/*` dependencies.
- Respect Public vs. Internal entry points:
  - `@zay/db` (Public/Developer) vs. `@zay/db/internal` (framework-internal for `@zay/core` ONLY).
  - `@zay/core` (Public API: `createZayKernel`, `ZayKernel`, default providers, `respond`, workflow helpers) vs. `@zay/core/internal` (framework-internal ONLY — forbidden in `apps/*`, `plugins/*`, and external modules).
- Keep browser-only dependencies out of server-only packages.
- Keep server-only dependencies out of browser-facing packages.

## 3.3 HTTP and SDK Boundaries

- Do not use raw `fetch()` directly inside Admin or Storefront feature components.
- Route HTTP calls through typed `@zay/js-sdk` resources (`adminSdk.admin.*`, `getStoreSdk().store.*`, `*.auth.*`) rather than generic `adminFetch()` / `storeFetch()` wrappers; reserve `client.request()` for dynamic third-party custom module endpoints.
- Every new public API route must have a corresponding typed SDK method in the same change.
- Keep API request and response types consistent.
- **Standardized HTTP Responses (`respond`)**: All core module routes, middleware errors, official plugins, and custom business modules must use `respond` (`respond.ok`, `respond.created`, `respond.accepted`, `respond.noContent`, `respond.list`, `respond.error`) from `@zay/module-sdk` (re-exported by `@zay/core`) instead of raw `c.json(...)`. `@zay/js-sdk` transparently unwraps `{ data }` envelopes and parses `{ error: { code, message, details, request_id? } }`.
- **No Hardcoded `http://localhost` Literals**: Never hardcode `http://localhost:...` in runtime code or tests. Derive default dev origins from `@zay/config` (`buildOriginUrl(PORTS.*)` / `resolveClientApiUrl(...)`), or use `https://*.zay.test` in isolated unit tests that cannot depend on `@zay/config`.
- **No Direct `process.env.*` Access**: Never read `process.env.*` directly in runtime application or package code (`packages/*/src`, `apps/*/src`, `apps/*/api`). Centralize all environment parsing and defaults in `@zay/config` (`loadEnv()` for server/core/db, `loadProxyEnv()` for Admin/Storefront BFF proxies and SSR clients).
- **Hosting-Agnostic Code**: Never couple runtime code or tests to a specific hosting provider (no `VERCEL`, `x-vercel-*`, or `onrender.com` references). Configure reverse-proxy trust generically via `TRUST_PROXY` and `TRUST_PROXY_IP_HEADER` so deployments move cleanly to any VPS (Nginx, Caddy, Docker, or cloud edge).
- **Consistent File Naming & Test Placement**: In `@zay/core` modules (`packages/core/src/modules/<module>/`), use kebab-case domain-prefixed filenames: `<module>-service.ts`, `<module>-routes.ts` (or `<sub-domain>-routes.ts`), and `<module>-schemas.ts` (never bare `service.ts`/`routes.ts`/`schemas.ts` or dot-separated `<name>.routes.ts`/`<name>.service.ts`). Place all test files under `tests/` (`tests/unit/`, `tests/*.integration.test.ts`, `tests/workflows/`) — never colocate `*.test.ts` files inside `src/`.
- **Import Path Conventions** (enforced by `pnpm check:imports`, documented in `docs/CODING_STANDARDS.md`):
  - Cross-package imports must use workspace package exports (`@zay/module-sdk`, `@zay/utils`, etc.), never relative paths or re-export indirection.
  - Same-package cross-directory imports in `@zay/core` and `@zay/ui` use Node.js subpath imports (`#rbac/middleware`, `#http/utils`, `#utils`, etc.) declared in `package.json` `"imports"`; apps use `@/*`.
  - Keep short `./` and `../` relative imports for nearby sibling files; never use `../../+` in `src/` and never self-import a package's own root entry point.

## 3.4 Frontend Feature Architecture

Use the existing feature structure:

`features/<domain>/{api,schemas,hooks,components|pages}`

Responsibilities:

- `api/`: HTTP communication.
- `schemas/`: Zod validation schemas.
- `hooks/`: TanStack Query and feature state hooks.
- `pages/`: One page component per file (for clean lazy code splitting).
- **Admin State & List Standard (`apps/admin`)**: Use `useListParams()` for URL-backed server-side search/filter/sort/offset, a single discriminated-union `useDisclosure<TOverlay>()` per page for drawers/modals (keeping drawer-only state inside the drawer component), `useConfirm()` for confirmations, `useAppMutation()` for toast + cache-invalidation mutations, `react-hook-form` + `zodResolver` backed by `features/<domain>/schemas/*.schema.ts` for **every** form (including inline forms, modals, and drawers — zero raw `useState` + manual `e.preventDefault()` forms), `@zay/ui` `DatePicker` (never raw `<input type="date">`), `Select` backed by `@zay/utils` `COUNTRY_OPTIONS` / `CURRENCY_OPTIONS` (never raw ISO2 country text inputs), `QueryErrorCard` on every query failure, hoisted/memoized `DataTable` `columns` (with `nowrap: true` on interactive control columns), and page-specific loading skeletons in `shared/components/QueryState.tsx`. Treat system RBAC roles (`isSystem`) as read-only (`View Matrix`) and evaluate wildcard permission grants (`*`, `<resource>:*`). Mount `<TooltipProvider>` at the app root and measure truncation overflow lazily on hover/focus (`<TooltipTrigger render={<div ... />} />`, zero eager per-cell `ResizeObserver` loops).
- **Storefront List & Shared UI Standard (`apps/storefront`)**: Use server-side `useInfiniteQuery` ("Load more") for catalog and customer order lists, `QueryErrorState` with retry on failed queries, pure `queryFn`s (move state/localStorage cleanup into `useEffect`) with stable `useMemo` deps (`mutateAsync` + primitive `isPending`), lazy hover/focus `TruncatedText`, `ZayBreadcrumbs`, `Select` backed by `COUNTRY_OPTIONS` for addresses/checkout, and mobile-safe container padding (`px-4 sm:px-6`). Both Admin and Storefront maintain jsdom `.test.tsx` component tests alongside `.test.ts` utility tests.
- **UI Layering & Resilient Media Standard (`@zay/ui` vs Apps)**: Apps (`apps/admin`, `apps/storefront`) should use Tailwind primarily for **layout** (`flex`, `grid`, `gap-*`, `space-y-*`, responsive breakpoints). Visual styling (surfaces, borders, rings, colors, typography, hover/focus/open states) belongs in `@zay/ui` primitives (`IconButton`, `IconBox`, `SearchInput`, `Chip`, `Surface`, `KeyValueRow`, `Heading`, `Text`) and semantic `@theme` tokens from `@zay/ui/tokens.css`, with shared filter chrome in `FilterChipShell`. Compose Base UI triggers via `render={<IconButton ... />}` / `render={<Button ... />}` instead of raw styled `<button>`/`<input>` elements, always add `shrink-0` to fixed-size icons and thumbnails inside flex rows, and handle `onError` (`failedSrc === src`) on every product `<img>` (Storefront `ProductImage`, Admin `ProductThumbnail` / `ProductDetailPage` / `ProductThumbnailField`) so dead/404 image URLs render a clean fallback placeholder instead of a broken image icon.
- **Semantic HTML & Accessibility Standard (Admin & Storefront)**: Never nest `<Button>` inside `<Link>` (use `<Button render={<Link ... />} nativeButton={false} />`) or `<div>` inside `<span>`. Every route must render `<main>` and a single `<h1>` without skipped heading levels; use `<nav aria-label="...">` (with `<ol><li>` + `aria-current="page"` for breadcrumbs), `<aside>`, `<article>`, `<th scope="col">`, `aria-label` on icon-only buttons and standalone inputs, `<Field htmlFor>` + `<Textarea id>`, `aria-pressed` on toggle groups, and `role="alert"` / `role="status"` on error and status banners.
- `hooks/`: React Query queries and mutations.
- `components/`: UI components.
- `pages/`: feature screens.

Components should not contain duplicated API logic or unnecessary business logic.

All Admin, Storefront, and Docs screens must be responsive and mobile-first (`360px` phones, `768px` tablets, `1280px+` desktops) with **zero horizontal overflow**:

- Always put `min-w-0` on CSS Grid and Flex children containing text, IDs, emails, URLs, or badges so intrinsic widths never push cards or badges outside their container; use `break-all` on unbroken identifiers (`ord_*`, `paycol_*`, `ful_*`, tracking numbers, emails, webhook URLs) and `shrink-0 whitespace-nowrap tabular-nums` on amounts and action controls.
- Group multiple status/type badges inside a dedicated `flex flex-wrap items-center gap-1.5` container and stack them below `<h1>` on mobile (`flex-col items-start gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3`) so badges never split across lines; render ID + timestamp metadata in a `mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5` row.
- Stack left/right key-value rows (`flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3`) and multi-input inline forms (`flex-col gap-2 sm:flex-row`) vertically on mobile instead of squeezing them on a single line.
- Pair multi-button CTA groups cleanly on mobile (e.g., `flex-wrap` in `PageHeader` actions, or full-width primary CTA + 2-column secondary row via `grid-cols-2` on `< sm`, inline `sm:flex` on desktop) so buttons never overflow or wrap into orphaned floating links.

---

# 4. Authentication and Security

## 4.1 Authentication

- Maintain the existing Better Auth + PostgreSQL authentication architecture.
- Block public `/auth/admin/sign-up/*` with `403 FORBIDDEN` (admin accounts must be created only via one-time `/auth/admin/setup` or `/auth/admin/accept-invite`).
- Enforce publishable API key `scopedSalesChannelIds` intersection on both store product listing and single-product retrieval routes.
- Wire `config.server.rateLimit.trustProxy` into every rate limiter and allow upload-sized bodies (`7 MiB`) specifically on `POST /admin/uploads` while keeping the `2 MiB` global default.
- Do not introduce development-only authentication bypasses.
- Do not trust client-provided roles.
- Keep Admin and Storefront authentication isolated.

## 4.2 Actor Isolation

- Admin staff authenticate through `/auth/admin/*`.
- Storefront customers authenticate through `/auth/store/*`.
- Customer sessions must never grant Admin permissions.
- Admin sessions must not be treated as customer sessions.

## 4.3 RBAC & Extension Security

- Every protected Admin API route must enforce an explicit permission using `requirePermission(...)`.
- Admin UI permission visibility must use the existing `@zay/admin-sdk` permission mechanisms.
- Never rely on frontend permission checks alone.
- Authorization must be enforced on the server.
- System RBAC roles (`isSystem`) are immutable and cannot be modified or deleted via API or extensions.
- **Module & Plugin Isolation (`extension-security.ts`)**: Pass scoped RBAC, provider, event bus, cron, and public-config facades to custom modules and plugins rather than raw kernel internals. Extension admin routes must fail closed (`401`), `tablePrefix` must match `^mod_`, module SQL scope validation must block CTEs/schema escapes/dynamic SQL, module resolution must enforce workspace containment and valid npm specifiers, core routes and `/kernel` must be protected against extension hijacking, payment webhooks must verify signatures and apply dedicated rate limiting, and logs/Redis URLs must redact credentials and tokens.

## 4.4 Security Testing

Test important security boundaries, including:

- Unauthenticated requests.
- Unauthorized requests.
- Admin/customer session isolation.
- Permission enforcement.
- Cross-store data isolation.
- Invalid and manipulated request data.
- Authentication expiration and invalid sessions.

Never weaken security checks just to make tests pass.

---

# 5. Mandatory Testing Standards

Testing is a required part of development.

Every meaningful business logic change MUST include appropriate automated tests.

Use the existing Vitest infrastructure and shared test utilities.

Testing is not optional and must not be postponed until the framework is considered production-ready.

## 5.1 Three Required Test Categories

### A. Unit Tests

Naming: `*.test.ts`

Purpose: Verify individual functions, services, classes, and business rules independently.

Required coverage:

- Normal successful behavior.
- Invalid inputs.
- Boundary conditions.
- Edge cases.
- Error handling.
- Business rule enforcement.
- Expected return values and side effects.

Guidelines:

- Mock external dependencies when appropriate.
- Do not mock the business logic being tested.
- Keep tests focused and deterministic.
- Avoid testing private implementation details.
- Prefer behavior-based assertions.

Every meaningful business logic source module must have corresponding unit tests.

Passive files containing only types, interfaces, constants, or static configuration do not require dedicated test files unless they contain meaningful behavior.

### B. Integration Tests

Naming: `*.integration.test.ts`

Purpose: Verify that multiple components work correctly together.

Required coverage where applicable:

- Database CRUD operations.
- Repository behavior.
- Database constraints.
- Module interactions.
- API and service integration.
- Authentication integration.
- Transaction commit and rollback.
- Data consistency.
- Concurrent operations.

Guidelines:

- Use PGlite for fast isolated database tests.
- Apply actual Drizzle migrations.
- Never mock database calls in database integration tests.
- Use real PostgreSQL for critical database behavior that requires verification against the production database engine.
- Clean up test resources after execution.
- Ensure tests are isolated and repeatable.

### C. Workflow Tests

Naming: `*.workflow.test.ts`

Purpose: Verify complete business processes using the real ZayJS `WorkflowEngine`.

Required coverage where applicable:

- Successful workflow execution.
- Failed workflow steps.
- Compensation behavior.
- Reverse-order compensation.
- Retry behavior.
- Idempotency.
- Partial failure.
- Duplicate execution.
- Final database consistency.

Workflow tests must validate observable business outcomes, not merely whether individual steps were called.

---

# 6. Test-First Development

For every new business feature:

1. Understand the requirement.
2. Identify expected behavior.
3. Identify failure scenarios.
4. Define test cases.
5. Write or update tests.
6. Implement the feature.
7. Run relevant tests.
8. Run the complete required test suite.
9. Review the implementation and test quality.

For existing code modifications:

- Update the corresponding tests.
- Add regression tests for bug fixes.
- Add integration or workflow tests when behavior crosses module or transaction boundaries.

Do not implement business logic without considering how its behavior will be tested.

---

# 7. Test Organization

Follow the existing package architecture.

Preferred organization:

- Unit tests under `packages/core/tests/unit/` (never colocated inside `src/`).
- Integration tests under package-level `tests/` directories.
- Workflow tests under `packages/core/tests/workflows/`.
- Shared fixtures and database helpers in reusable test helpers.

```text
packages/core/
├── src/
│   ├── modules/
│   │   ├── pricing/
│   │   │   ├── pricing-routes.ts
│   │   │   ├── pricing-schemas.ts
│   │   │   └── pricing-service.ts
│   │   └── inventory/
│   │       ├── allocator.ts
│   │       ├── inventory-routes.ts
│   │       └── inventory-service.ts
│   └── workflows/
│       ├── engine/
│       └── complete-cart.workflow.ts
└── tests/
    ├── helpers/
    │   └── test-db.ts
    ├── unit/
    │   ├── inventory-allocator.test.ts
    │   ├── pricing-service.test.ts
    │   ├── providers.test.ts
    │   └── rbac.test.ts
    ├── auth-isolation.integration.test.ts
    └── workflows/
        └── complete-cart.workflow.test.ts
```

Do not create empty or meaningless test files simply to satisfy a file-count requirement.

Every test must verify actual behavior.

---

# 8. Regression and Reliability

Every bug fix MUST include a regression test reproducing the original failure.

Never:

- Delete tests to make CI pass.
- Weaken assertions without a valid reason.
- Skip failing tests without documented justification.
- Use excessive mocks to hide integration problems.
- Ignore flaky tests.
- Ignore resource cleanup.
- Hardcode test results.
- Claim a test passed without executing it.

Flaky tests must be investigated and fixed rather than permanently ignored.

---

# 9. Database Reliability

Database integrity is a critical requirement for commerce.

Test important database behavior, including:

- Unique constraints.
- Foreign key constraints.
- Cascading behavior.
- Transaction rollback.
- Transaction isolation.
- Concurrent inventory reservations.
- Overselling prevention.
- Idempotent operations.
- Migration compatibility.
- Data integrity after workflow failures.

PGlite is useful for fast automated tests but does not replace real PostgreSQL verification.

Critical PostgreSQL-specific behavior must be tested against real PostgreSQL.

Never assume that passing PGlite tests proves all production PostgreSQL behavior is correct.

---

# 10. Test Quality and Coverage

Do not optimize exclusively for code coverage percentages.

Prioritize:

1. Business logic correctness.
2. Data integrity.
3. Transaction safety.
4. Workflow reliability.
5. Security boundaries.
6. Error handling.
7. Regression prevention.

Use coverage reports to discover untested meaningful logic.

A test that executes code without asserting meaningful behavior does not count as sufficient test coverage.

Avoid redundant tests that verify the same behavior repeatedly.

---

# 11. Continuous Integration

All required checks must run automatically in CI.

The CI pipeline must validate:

- Dependency installation.
- Build.
- Type checking.
- Unit tests.
- Integration tests.
- Workflow tests.

Requirements:

- Use the package manager and version declared by the repository.
- Ensure all test files are included in the appropriate jobs.
- Avoid test filename filters that silently exclude existing suites.
- Use deterministic test environments.
- Fail CI when required tests fail.
- Preserve test logs and useful failure information.
- Run real PostgreSQL integration tests in an appropriate CI service when required.

Do not create duplicate CI pipelines when an existing one can be extended.

No changes should be merged into the protected main branch unless all required checks pass.

---

# 12. Plugin Architecture

- Use the existing provider interfaces.
- Keep vendor SDKs in independent plugins.
- Maintain compatibility with the core provider contracts.
- Validate plugin configuration.
- Handle provider failures explicitly.
- Test plugin initialization and registration.
- Test provider behavior using appropriate unit and integration tests.
- Avoid coupling core modules to vendor-specific implementations.

---

# 13. Documentation Requirements

Update documentation (`apps/docs/content/docs/` and relevant `README.md` files) **in the same change** whenever modifying:

- Public APIs, HTTP endpoints, or `@zay/js-sdk` methods.
- Provider interfaces, official plugins, or workspace packages.
- Environment variables (`@zay/config`) or `zay.config.ts` options.
- Database schemas or Saga workflows.
- Runtime prerequisites (Node.js, pnpm, PostgreSQL), CLI scripts, or CI workflows.
- Installation, migration, or deployment procedures.
- Breaking changes or deprecations.

Documentation must describe actual implemented behavior.

Never document planned behavior as if it already exists.

After syncing docs, run `pnpm --filter @zay/docs typecheck` (which runs `verify-docs.mjs` and `tsc --noEmit`) to verify zero broken links or stale package references.

## Engineering Docs

| Document | Scope |
| --- | --- |
| [`docs/CODING_STANDARDS.md`](./docs/CODING_STANDARDS.md) | Code style, typing, imports, `respond.*`, and review checklist |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Package dependency boundaries, `/internal` exports, kernel lifecycle |
| [`docs/MODULE_AUTHORING.md`](./docs/MODULE_AUTHORING.md) | Private/public module contracts, scaffolding, and `zay.config.ts` |
| [`docs/CLI_AND_DISTRIBUTION.md`](./docs/CLI_AND_DISTRIBUTION.md) | `mingalahq/zayjs-cli` GitHub install and pinned-tag starter flow |
| [`docs/TESTING.md`](./docs/TESTING.md) | Verification gates, test suites, `createTestZayKernel`, isolation |
| [`docs/RELEASING.md`](./docs/RELEASING.md) | SemVer alignment, tagging `mingalahq/zayjs`, CLI release checks |

---

# 14. AI Coding Agent Rules

Before changing code:

1. Read this `AGENTS.md`.
2. Inspect relevant source files.
3. Inspect existing tests.
4. Understand package boundaries.
5. Identify affected dependencies.
6. Determine which test categories are required.

While implementing:

- Follow existing naming conventions.
- Reuse existing infrastructure.
- Avoid unnecessary dependencies.
- Avoid unrelated refactoring.
- Do not silently change public APIs.
- Add tests for every meaningful behavior change.

After implementing:

1. Run relevant unit tests.
2. Run relevant integration tests.
3. Run relevant workflow tests.
4. Run type checking.
5. Run build validation where applicable.
6. Report actual results.

If a test cannot be executed, clearly state why.

Never claim successful verification without actual execution.

Do not modify or remove existing tests merely to hide implementation failures.

## 14.1 Mandatory Coding Standards Review & Lockfile Sync

Applies to **every code change**, including one-line fixes.

1. **Read before editing:** Review relevant sections of `docs/CODING_STANDARDS.md` and `.agents/skills/zayjs-framework/SKILL.md`.
2. **API responses:** Never copy legacy `c.json(...)` during refactors. Use `respond.*` from `@zay/module-sdk`. Exceptions: `/openapi.json` and `idempotency.ts` replay.
3. **Architecture:** Keep `create-kernel.ts` and `router-bootstrap.ts` limited to composition and lifecycle. Domain routes, subscribers, and notification copy belong in their owning modules.
4. **Lockfile sync:** After any `package.json` dependency change, run `pnpm install --no-frozen-lockfile`, then verify with `pnpm install --frozen-lockfile`.
5. **Final review:** Review the complete final diff against coding standards. Fix violations introduced by the change before completion.

---

# 15. Pull Request Requirements

Every pull request must explain:

- What changed?
- Why was it changed?
- Which packages or modules were affected?
- Which tests were added or updated?
- Which verification commands were executed?
- Were any public APIs or database schemas changed?
- Are there migration or compatibility considerations?

A pull request that introduces business logic without appropriate tests is incomplete.

---

# 16. Definition of Done

A feature or bug fix is considered complete only when:

- [ ] The implementation follows ZayJS architecture.
- [ ] Existing package boundaries are respected.
- [ ] Appropriate unit tests are added or updated.
- [ ] Appropriate integration tests are added or updated.
- [ ] Appropriate workflow tests are added or updated.
- [ ] Regression tests are included for bug fixes.
- [ ] Database migrations are included where necessary.
- [ ] Type checking passes.
- [ ] Required tests pass.
- [ ] Build validation passes.
- [ ] Documentation is updated where necessary.
- [ ] No unrelated tests have been removed or weakened.

Not every change requires all three test categories. The required categories depend on the behavior and boundaries affected by the change.

However, every meaningful business logic change must have appropriate automated test coverage.

---

# 17. Verification Commands

Use the scripts defined in the current repository:

```bash
pnpm install
pnpm format:check
pnpm lint
pnpm check:imports
pnpm check:tests
pnpm typecheck
pnpm build
pnpm test:unit
pnpm test:integration
pnpm test:workflow
pnpm test:all
```

Never merge unverified changes into the protected `main` branch.

---

# Final Principle

ZayJS is built for long-term maintainability.

Architecture defines how the framework is structured. Tests prove that its behavior is reliable. CI protects that reliability over time.

Every contributor is responsible for preserving all three.
