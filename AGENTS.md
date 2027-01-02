# ZayJS Engineering Guide

Mandatory architectural, coding, security, and testing standards for all contributors and AI agents working on ZayJS.

---

## 1. Core Principles

- **Framework, Not Single Store:** Design for arbitrary currencies, regions, locales, deployments, and extensions. Centralize config in `@zay/config` and pure runtime helpers in `@zay/utils`.
- **Architecture First:** Inspect existing interfaces, services, repositories, and workflows before coding. Reuse established abstractions and implement the smallest maintainable solution.
- **Maintainability:** Prefer explicit, readable code over clever abstractions. Avoid duplicated business logic, silent error handling, hidden side effects, and unnecessary breaking changes.

---

## 2. Domain Architecture

### Domain Isolation
- Schema files live in `packages/db/src/schemas/<module>.ts`; domain logic lives in `packages/core/src/modules/<module>/` (`<module>-service.ts`, `<module>-routes.ts`, `<module>-schemas.ts`).
- Never import another domain's Drizzle tables or write direct cross-module SQL joins. Use `defineLink(...)` and `remoteQuery.graph(...)`.

### Database Ownership
- `@zay/db` owns schemas, migrations, repositories, links, and seeders (`packages/db/src/seed/*`). Business rules belong in `@zay/core`.
- Always include additive migrations for schema changes; never silently rewrite released migrations.
- Preserve InMemory and PostgreSQL repository parity.

### Saga Workflows
- Multi-step state mutations (cart completion, orders, payments, refunds, fulfillments, product creation, multi-step inventory) must run through `WorkflowEngine` (`createWorkflow`, `createStep`, `stepResponse`).
- Every mutating step must define reverse-order compensation, explicit failure handling, and idempotency where applicable.

### Extension Model
- **ZayCore** owns core packages, core commerce domains, and official plugins (`ZayPlugin`, e.g. `@zay/queue-bullmq`). Keep vendor SDKs in independent plugins depending only on `@zay/types` and `@zay/module-sdk`.
- **Developers** build custom business modules (`ZayModule` via `@zay/module-sdk`) owning `mod_<slug>_*` tables with `validateModuleSqlScope` guardrails and explicit auditable migrations. Never introduce a competing extension model.

---

## 3. Package Boundaries

### Package Ownership

| Package | Responsibility |
| --- | --- |
| `@zay/config` | Environment loading, defaults, CORS, origin matching, URL resolution |
| `@zay/utils` | Zero-dependency, isomorphic pure helpers |
| `@zay/types` | Shared DTOs, interfaces, error codes (`ZAY_ERROR_CODES`), Zod schemas |
| `@zay/module-sdk` | Custom module SDK (`defineModule`, `ModuleContext`, `respond`) |
| `@zay/js-sdk` | Typed Admin, Store, and Auth HTTP clients |
| `@zay/ui` | Shared React UI primitives and `@zay/ui/tokens.css` |
| `@zay/db` | Drizzle schemas, migrations, repositories, links, remote queries |
| `@zay/core` | Kernel, domain services, workflows, auth, RBAC, events |

### Dependency & Import Rules
Enforced automatically by `pnpm check:imports`:
- Zero circular dependencies across `packages/`, `plugins/`, and `apps/`.
- Leaf packages (`@zay/types`, `@zay/config`, `@zay/utils`, `@zay/ui`) have zero `@zay/*` dependencies.
- Respect internal entry points: `@zay/db/internal` is for `@zay/core` only; `@zay/core/internal` is forbidden in `apps/*`, `plugins/*`, and external modules.
- Use workspace exports across packages, `#...` subpath imports inside `@zay/core` and `@zay/ui`, `@/*` inside apps, and `./` or `../` for nearby siblings. Never use `../../+` in `src/`.

### HTTP, SDK & Environment Rules
- **SDK Only:** Route Admin/Storefront requests through typed `@zay/js-sdk` resources (never raw `fetch()` in feature components). Every new public API route requires a typed SDK method in the same change.
- **Unified Responses:** Use `respond.*` from `@zay/module-sdk` instead of raw `c.json(...)` (exceptions: `/openapi.json` and `idempotency.ts` replay). Parse JSON bodies with `parseJsonBody(c, schema)` from `#http/utils`.
- **No Raw `process.env` or `localhost`:** Read environment variables exclusively via `@zay/config` (`loadEnv()`, `loadProxyEnv()`). Derive dev origins via `buildOriginUrl(PORTS.*)` / `resolveClientApiUrl(...)`. Keep code hosting-agnostic (`TRUST_PROXY`, `TRUST_PROXY_IP_HEADER`).

---

## 4. Frontend Standards

### Feature Structure

```text
features/<domain>/
├── api/          # Typed SDK calls
├── schemas/      # Zod validation schemas (*-schema.ts)
├── hooks/        # TanStack Query queries, mutations, and feature state
├── lib/          # Pure mappers (<entity>-mappers.ts) and utilities (*-utils.ts)
├── components/   # Reusable feature drawers, modals, and cards
└── pages/        # One page component per file (lazy code splitting)
```

### React & State Hygiene
- **State Primitives:** Use `useListParams()` for URL-backed search/filter/sort/offset, a single discriminated-union `useDisclosure<TOverlay>()` per page, `useConfirm()` for confirmations, `useAppMutation()` for toast + cache invalidation, and `react-hook-form` + `zodResolver` for every form.
- **Minimal `useEffect`:** Reset drawer/modal forms inside open handlers (never `useEffect`), lazy-mount child drawers/modals on open via `*Content` wrappers (`if (!open) return null; return <*Content key={...} />`), and use RHF `values` + `resetOptions: { keepDirtyValues: true }` for server-hydrated forms.
- **Pure Mappers & Constants:** Extract payload/form transforms into `lib/<entity>-mappers.ts` with defaults named `DEFAULT_<ENTITY>_VALUES`. Use shared `ALL_OPTION_VALUE = "__all__"` from `@/shared/constants/filters` for `"All ..."` selects and `"None"` for empty optional select labels.
- **Prop Ordering & Naming:** Order component props strictly `boolean` -> `string` -> `number` -> objects/arrays/`ReactNode` -> functions (`on*`). Keep app-internal `*Props` interfaces non-exported (public `*Props` live in `@zay/ui` only). Use full-word variable names and inline short Tailwind classes directly.
- **Server Pagination & Loading:** Admin `DataTable` pages use server-side SQL `listPaginated` with memoized `columns`; Storefront lists use `useInfiniteQuery`. Always render `QueryErrorState` on failure and page-specific skeletons from `shared/components/QueryState.tsx`.

### UI & Minimal Chrome
- **Buttons:** `@zay/ui` `<Button>` uses compact sizes (`sm`, default `md: px-3 py-1.5 text-xs`, `lg`), `rounded-lg`, and bordered neutral `secondary`. Keep labeled `<Button>` elements text-only (no decorative icons). Use `variant="secondary"` for Admin `PageHeader` `Create`/`Invite` buttons and `[ Cancel (secondary) ] [ Primary ]` for drawer/modal/card footer pairs.
- **Actions & Chrome:** Use `<ActionsMenu>` (`@/shared/components/ActionsMenu`) across DataTable rows, detail page headers, and settings entry rows. Keep `SidebarUserMenu` minimal (avatar + name + `•••`, Theme toggle, Log out). Omit decorative `<Badge>` chips in Admin (`StatusBadge` for real statuses only).
- **Confirm, Error & Empty Copy:** Omit decorative alert/warning icon badges in `ConfirmDialog`, `QueryErrorState`, `ErrorBoundary`, and `DataTable` error views. Write `confirm()` titles in concise Title Case without `?` (`Log Out`, `Delete Product`, `Cancel Order`) plus one short outcome sentence. Use user-facing copy and Myanmar-based input placeholders (`Kyaw Kyaw`, `kyawkyaw@example.com`, `Yangon`, `YGN`, `Thingyan Sale`, `MGL-*`, `+95 9...`).
- **Styling & Media:** Use Tailwind in apps primarily for layout; keep visual tokens in `@zay/ui/tokens.css`. Use `@zay/ui` `DatePicker` and `Select` (`COUNTRY_OPTIONS` / `CURRENCY_OPTIONS`). Handle `onError` (`failedSrc === src`) on every product `<img>`.

### Accessibility & Responsive Layout
- **Semantic HTML:** Never nest `<Button>` inside `<Link>` (use `<Button render={<Link ... />} nativeButton={false} />`) or `<div>` inside `<span>`. Every route needs `<main>`, a single `<h1>`, `<nav aria-label>`, `<th scope="col">`, `aria-label` on icon-only controls, `role="alert"` / `role="status"` on banners, and lazy hover/focus tooltips (`<TooltipTrigger render={<div ... />} />`).
- **Mobile-First (`360px`+):** Prevent horizontal overflow with `min-w-0`, `break-all` on IDs/emails/URLs/SKUs, `shrink-0 whitespace-nowrap tabular-nums` on amounts/actions, and `flex-col sm:flex-row` stacking on key-value rows and multi-input forms.

---

## 5. Security & Auth

- **Actor Isolation:** Admin staff authenticate via `/auth/admin/*`; customers via `/auth/store/*`. Block public `/auth/admin/sign-up/*` (`403 FORBIDDEN`); admin accounts are created only via `/auth/admin/setup` or `/auth/admin/accept-invite`.
- **Server-Side RBAC:** Enforce `requirePermission(...)` on every protected Admin route and mirror visibility with `@/shared/rbac` (`PermissionGate`, `useCanPermission`). System RBAC roles (`isSystem`) are immutable and read-only (`View`).
- **Channel & Upload Hardening:** Enforce publishable API key `scopedSalesChannelIds` on store product list and detail routes. Wire `trustProxy` on rate limiters and keep `7 MiB` upload limits scoped to `POST /admin/uploads` (`2 MiB` global default).
- **Extension Isolation:** Pass scoped facades (never raw kernel internals) via `extension-security.ts`. Fail closed (`401`) on extension admin routes, enforce `^mod_` table prefixes, verify payment webhook signatures, and redact credentials in logs.

---

## 6. Testing Standards

Every meaningful business logic change requires automated tests. Never colocate `*.test.ts` inside `src/`; place tests under package-level `tests/` (`tests/unit/`, `tests/workflows/`, `tests/*.integration.test.ts`).

| Suite | Naming | Scope |
| --- | --- | --- |
| Unit | `*.test.ts` / `*.test.tsx` | Pure logic, services, edge cases, error paths, jsdom UI flows |
| Integration | `*.integration.test.ts` | PGlite + real Drizzle migrations, CRUD, constraints, auth, transactions |
| Workflow | `*.workflow.test.ts` | Real `WorkflowEngine`, reverse compensation, retries, idempotency |

- **Regression Rule:** Every bug fix must include a regression test reproducing the original failure.
- **Database Integrity:** Test unique/FK constraints, rollbacks, concurrent inventory reservations, and overselling prevention; verify PostgreSQL-specific behavior against real PostgreSQL.
- **Integrity Rules:** Never delete tests, weaken assertions, or claim tests passed without running them.

---

## 7. Documentation

Update `apps/docs/content/docs/` and relevant `README.md` files in the same change whenever modifying public APIs, SDK methods, packages, plugins, env vars, schemas, workflows, or CLI commands. Run `pnpm --filter @zay/docs typecheck` after doc updates.

| Document | Scope |
| --- | --- |
| [`docs/CODING_STANDARDS.md`](./docs/CODING_STANDARDS.md) | Code style, typing, imports, `respond.*`, review checklist |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Package boundaries, `/internal` exports, kernel lifecycle |
| [`docs/MODULE_AUTHORING.md`](./docs/MODULE_AUTHORING.md) | Custom module contracts, scaffolding, `zay.config.ts` |
| [`docs/CLI_AND_DISTRIBUTION.md`](./docs/CLI_AND_DISTRIBUTION.md) | `mingalahq/zayjs-cli` install and starter flow |
| [`docs/TESTING.md`](./docs/TESTING.md) | Verification gates, suites, `createTestZayKernel` |
| [`docs/RELEASING.md`](./docs/RELEASING.md) | SemVer alignment, tagging, release checks |

---

## 8. Agent Workflow

1. **Before Editing:** Read this guide, `docs/CODING_STANDARDS.md`, and inspect the target source and tests.
2. **During Implementation:** Keep `create-kernel.ts` and `router-bootstrap.ts` limited to composition; avoid unrelated refactors; sync lockfiles (`pnpm install --no-frozen-lockfile` then `--frozen-lockfile`) after any `package.json` dependency change.
3. **Before Completion:** Review the full diff against coding standards, run all affected checks, and report actual results honestly.

---

## 9. Verification

```bash
pnpm format:check
pnpm lint
pnpm check:imports
pnpm check:tests
pnpm typecheck
pnpm build
pnpm test:unit
pnpm test:integration
pnpm test:workflow
```
