# ZayJS Coding Standards

Authoritative TypeScript standards for `packages/`, `plugins/`, `apps/`, and custom business modules.

**Stack**: Node.js 22+ · TypeScript 5.7 (`strict`, ESM) · pnpm · Hono · Drizzle ORM · PostgreSQL / PGlite · Better Auth · Zod · React 19 · TanStack Query · Vite · Next.js 15 · Base UI · Tailwind CSS v4 · Vitest · Biome.

---

## 1. Non-Negotiables

- **Flat, explicit flow**: Use guard clauses and early returns. Avoid one-off micro-helpers that obscure simple logic.
- **Single-responsibility files**: Name files by concrete responsibility (`errors.ts`, `request-parsers.ts`, `error-handler.ts`), not catch-all `utils.ts` dumps.
- **Clear domain naming**: Use full nouns (`orderItem`, `fulfillmentSet`, `location`, `result`), not cryptic abbreviations (`ri`, `fset`, `loc`, `res`).
- **No hardcoded environment assumptions**: Zero `http://localhost:...` literals, zero direct `process.env.*` in runtime `src/` (use `@zay/config`), and zero hosting-specific code.
- **Strict package boundaries**: Acyclic imports, downward dependency direction, and zero `@zay/*/internal` leaks (`pnpm check:imports`).
- **Domain isolation**: Never join another module's Drizzle tables directly; use `defineLink` + `RemoteQueryEngine`.
- **Server-authoritative commerce**: Validate all untrusted input with Zod; never trust client prices, totals, roles, or actor IDs.
- **No silent error swallowing**: Never use empty `catch {}` or `.catch(() => {})`.
- **Verify before claiming done**: Run `format:check`, `lint`, `check:imports`, `check:tests`, `typecheck`, `build`, and tests.

---

## 2. Layout & Naming

### Monorepo Ownership

| Location | Owns | Entry Points |
|---|---|---|
| `packages/*` | Core libraries, SDKs, scaffolders (`@zay/types`, `@zay/config`, `@zay/utils`, `@zay/db`, `@zay/core`, `@zay/module-sdk`, `@zay/admin-sdk`, `@zay/js-sdk`, `@zay/ui`, `create-zay-*`) | `src/index.ts` (public), `src/internal.ts` (internal) |
| `plugins/*` | Official infrastructure plugins (`@zay/queue-bullmq`, etc.) | `src/index.ts`, optional `src/admin.tsx` |
| `apps/*` | Hosts & UIs (`@zay/server`, `@zay/admin`, `@zay/storefront`, `@zay/docs`) | `src/features/<domain>/{api,schemas,hooks,components,pages}` |
| Custom modules | Business domains built on `@zay/module-sdk` | `src/{index,schema,service,routes}.ts`, `tests/` |

### File Naming

| Kind | Rule | Examples |
|---|---|---|
| Modules, repos, providers, workflows, utils | Pure `kebab-case.ts` (no dot role suffixes like `*.repository.ts`, `*.api.ts`) | `order-repository.ts`, `basic-search-provider.ts`, `complete-cart-workflow.ts`, `orders-api.ts` |
| `@zay/core` domains (`modules/<module>/`) | Domain-prefixed `kebab-case.ts` (no bare `service.ts` or `<name>.routes.ts`) | `order-service.ts`, `order-routes.ts`, `order-schemas.ts` |
| React components | `PascalCase.tsx` in apps; `kebab-case.tsx` in `@zay/ui` | `ProductDetailPage.tsx`, `data-table.tsx` |
| Tests | Always under `tests/` (never inside `src/`) | `tests/unit/*.test.ts(x)`, `tests/*.integration.test.ts`, `tests/workflows/*.workflow.test.ts` |

### Identifiers & Verbs

| Element | Convention | Examples |
|---|---|---|
| Variables & functions | `camelCase` (verb-first for functions) | `registeredModules`, `resolveModule()` |
| Classes, types, interfaces | `PascalCase` | `ModuleLoader`, `ZayKernelOptions` |
| Constants | `UPPER_SNAKE_CASE` | `DEFAULT_TIMEOUT_MS` |
| Booleans | `is`, `has`, `can`, `should` | `isInitialized`, `hasPermissionMatch` |
| Collections | Plural nouns | `loadedPlugins`, `shippingOptions` |
| Generics | Descriptive `T*` | `TInput`, `TOutput`, `TRouter` |

**Standard verbs**: `assert*` (throw on failure), `validate*` (check/parse), `to*`/`from*` (convert), `get*`/`extract*`/`find*`/`list*` (read), `parse*`/`normalize*` (shape), `create*`/`define*`/`build*` (construct), `register*`/`unregister*`, `resolve*`/`load*`/`unload*`, `execute*`, `log*`, `cleanup*`/`dispose*`, `start*`/`stop*`/`destroy*`.

### Repository Method Semantics

```ts
findById(id: string): Promise<T | null>; // null when absent
getById(id: string): Promise<T>;         // returns T or throws documented error
list(filters?: F): Promise<T[]>;         // returns array (never null/undefined)
create(input: CreateInput): Promise<T>;  // returns created entity
update(id: string, input: UpdateInput): Promise<T | null>;
delete(id: string): Promise<boolean>;
```

---

## 3. TypeScript & Control Flow

- Keep `"strict": true` everywhere; never weaken compiler flags.
- Avoid `any` and unnecessary `as` casts; accept `unknown` at untrusted boundaries and narrow with Zod or type guards.
- Use `import type` for type-only imports; declare explicit return types on exported public functions.
- Always use `{}` braces for control-flow blocks (`style/useBlockStatements`).
- Use guard clauses and early returns; omit redundant `else` after `return`/`throw` (`complexity/noUselessElse`).
- Avoid nested ternaries (`style/noNestedTernary`), useless ternaries (`complexity/noUselessTernary`), and inline ternaries inside error constructors or log calls.
- Keep function cognitive complexity at or below 20 (`complexity/noExcessiveCognitiveComplexity` is an error).
- Separate distinct logical steps with a single blank line (never consecutive blank lines).
- Order module declarations consistently: `Imports → Exported interfaces/types → Internal interfaces/types → Module constants → Private helpers → Exported classes/functions/components` (keep value-derived types such as `z.infer` or `ReturnType` directly below their source).
- Use `interface` for object shapes, DTOs, options, deps, and component props; use `type` for unions, intersections, function signatures, and inferred/utility types.

---

## 4. Imports & Package Boundaries

| Category | Convention | Example |
|---|---|---|
| External package | Package specifier | `import { Hono } from "hono";` |
| Cross-package | Workspace public export | `import { respond } from "@zay/module-sdk";` |
| Same-package cross-dir | Package `#*` subpath | `import { requirePermission } from "#rbac/middleware";` |
| Same-app cross-dir | App `@/*` alias | `import { adminSdk } from "@/shared/api/client";` |
| Sibling files | Relative `.js` (ESM) | `import { OrderService } from "./order-service.js";` |

**Hard rules** (enforced by `pnpm check:imports`):
- Never use deep relative paths (`../../+` in `src/`).
- Never import `@zay/core/internal` or `@zay/db/internal` from `apps/*`, `plugins/*`, or custom modules.
- Never self-import a package's own root entry point.
- Leaf packages (`@zay/types`, `@zay/config`, `@zay/utils`, `@zay/ui`) must have zero `@zay/*` dependencies.
- Dependency direction flows strictly downward: `apps/*` / `plugins/*` → public SDKs & `@zay/core` → `@zay/db` → leaf packages.

---

## 5. Architecture & Lifecycle

- **Core (`@zay/core`, `@zay/db`)**: Reusable commerce engine only — never merchant-specific business rules.
- **Official Plugins (`plugins/*`)**: Infrastructure adapters via `definePlugin` using public contracts only.
- **Custom Modules (`@zay/module-sdk`)**: Business domains via `defineModule` owning `mod_<slug>_*` tables, services, routes, and `@zay/admin-sdk` UI extensions.
- **Lifecycle states**: Model explicit states (`"created" | "starting" | "running" | "stopping" | "stopped" | "failed"`), reject invalid transitions, roll back partial boot in reverse order, and keep `shutdown()` idempotent.
- **Safe teardown**: Wrap teardown callbacks in `try { await fn(); } catch (err) { ... }` so sync throws cannot break rollback.
- **Explicit migrations**: Never auto-run DB migrations on HTTP startup; use `pnpm db:migrate` / `runCoreMigrations` / `applyModuleMigrations`.

---

## 6. Database & Money

- **Minor-unit integers**: Store all amounts as integers (`cents`, whole `MMK`/`JPY`, thousandths for `KWD`/`BHD`). Convert/format with `@zay/utils` (`toMinorAmount`, `toMajorAmount`, `formatCurrencyAmount`).
- **Transactions & locking**: Wrap multi-write invariants in `db.transaction(...)`, lock mutable rows with `.for("update")`, guard state transitions atomically in SQL (`WHERE id = $1 AND status = '...'`), and keep external HTTP/payment calls outside transactions.
- **Persistence errors**: Map DB driver failures at the repository boundary (`UniqueConstraintViolationError`, `ForeignKeyViolationError`, `SerializationFailureError`); keep domain errors (`InsufficientInventoryError`) separate.
- **Query discipline**: Use SQL-level `listPaginated` (`LIMIT`/`OFFSET`/`COUNT(*)`), batch lookups with `inArray`/`findByIds` (no N+1), escape `ILIKE` wildcards (`%`, `_`, `\`), and never interpolate raw SQL (`sql.raw`).
- **Migrations**: Prefer additive migrations; never edit an already-applied migration.

---

## 7. HTTP, Auth & Extension Security

### Transport & Envelopes
- Keep route handlers thin: `parseJsonBody(c, schema)` → authorize → call service/workflow → return via `respond.*`.
- Always use `respond.ok`, `respond.created`, `respond.noContent`, `respond.list`, or `respond.error` from `@zay/module-sdk` (never raw `c.json()`).
- Keep REST responses and `@zay/js-sdk` types synchronized in the same change.
- Support `Idempotency-Key` on mutation routes where retries could duplicate charges or reservations.

### Auth, RBAC & Webhooks
- Keep Better Auth sessions isolated: Admin (`/auth/admin/*`) vs Customer (`/auth/store/*`). Block public `/auth/admin/sign-up/*` (`403`).
- Guard every `/admin/*` route with `requirePermission(...)` or `requireModulePermission(...)`.
- System RBAC roles (`isSystem`) are immutable — reject updates and deletes server-side.
- Verify webhook signatures (`HMAC-SHA256`, 300s default replay tolerance) and `PaymentProvider.verifyWebhookSignature` with dedicated rate limiting and opaque error responses.
- Protect outbound webhooks against SSRF (`assertSafeWebhookUrl` / `assertSafeWebhookDestination` + `redirect: "error"`).
- Never log or return secrets, Redis credentials, SQL statements, or stack traces.

### Module & Plugin Isolation (`extension-security.ts`)
- Pass scoped RBAC, provider, event bus, cron, workflow, and public-config facades to extensions — never raw kernel internals.
- Enforce fail-closed `401` on extension admin routes, `^mod_` `tablePrefix`, and hardened SQL scope guards (blocking nested comments, CTE escapes, schema escapes, and dynamic SQL).
- Share reserved permission/route/event prefixes from `@zay/utils` (`RESERVED_*`, `isReservedExtensionNamespace`) across `@zay/core` and scaffolders.

---

## 8. Errors, Logging & Workflows

### Errors
- **Propagate fatal errors**: Never silence failures in DB writes, transactions, workflow steps, or boot/shutdown.
- **Non-critical side effects**: Log intentionally non-fatal failures via `nonCriticalError(scope, error, logger)` from `#kernel/logger`.
- **Semantic HTTP errors**: Throw `ZayHttpError` subclasses (`BadRequestError`, `ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `ServiceUnavailableError`) with `{ cause }` when wrapping errors.
- **Typed internal errors**: Use `PersistenceError`, `ExtensionSecurityError`, `ModuleMigrationError`, `ModuleResolutionError`, and `ProviderRegistryError` at boot/DB boundaries.
- **UI error sanitization**: Format user-facing errors with `getUserErrorMessage` / `formatActionError` (`@zay/utils`), and unwrap `WorkflowExecutionError` via `toWorkflowHttpError`.

### Logging & Workflows
- **Structured logging**: Use `ZayLogger` (`info`, `warn`, `error`) with `"[Module] Failed to [action] [resource]"` messages and `{ ..., error }` context preserving original `Error` objects (see `docs/error-and-logging-standardization.md`). Zero direct `console.*` in `@zay/core` or `plugins/*`.
- **Async & resources**: Never leave floating promises; release DB clients, locks, timers, and `AbortController`s in `finally`.
- **Saga workflows (`WorkflowEngine`)**: Deterministic steps, reverse-order (LIFO) compensations, preserved cause errors, explicit timeouts/retries, and transactional outbox event publishing.

---

## 9. Frontend & UI (`@zay/ui`, Admin, Storefront)

### Styling & Tokens
- Import `@zay/ui/tokens.css` in app entry CSS (`index.css` / `globals.css`).
- Use semantic Tailwind v4 utilities (`bg-surface`, `text-fg-muted`, `border-border`, `ring-ring`) in `@zay/ui` — never inline `var(--zay-*, ...)` fallbacks.
- Use Tailwind in apps primarily for layout (`flex`, `grid`, `gap-*`, `space-y-*`, responsive breakpoints). Keep domain logic out of `@zay/ui`.

### Components, Handlers & Structure
- **Functions & handlers**: Top-level exported components/hooks use `function` declarations; internal handlers use `handle*` arrow functions (`const handleCreate = async (...) => {}`); `on*` is reserved for component props.
- **Prop ordering**: List data/config props before `on*` callbacks (e.g., `error`, `title`, `onRetry`).
- **Routes & colocation**: Centralize app paths in `src/shared/constants/routes.ts` (`ROUTES`). Keep single-page overlay types and page-specific filter keys colocated; promote constants/types to feature or `shared/constants/` only when reused across 2+ files.
- **Minimal chrome**: In Admin, use single-verb action/confirm labels (`Create`, `Save`, `Cancel`, `Edit`, `View`, `Delete`). In Storefront, use descriptive labels that name the result (`Add to bag`, `Continue shopping`, `Save address`). Render `<EmptyState>` directly without `<Card>`, and omit decorative icon boxes in `DataTable` rows (keep product thumbnails and ISO badges).

### State, Forms & Accessibility
- **Server state & forms**: Use TanStack Query with centralized `queryKeys` (no `useState` + `useEffect` mirrors), `react-hook-form` + `zodResolver`, `DatePicker` instead of `<input type="date">`, and `Select` backed by `@zay/utils` `COUNTRY_OPTIONS` / `CURRENCY_OPTIONS`.
- **Responsive & resilient UI**: Add `shrink-0` on fixed icons/thumbnails and `min-w-0` on text/ID children inside flex rows (`360px` safe). Handle `onError` (`failedSrc === src`) on every product `<img>`.
- **System roles UI**: Treat `isSystem` roles as read-only (`View`) and evaluate wildcard grants (`*`, `<resource>:*`).
- **Accessibility**: Semantic HTML (`<main>`, single `<h1>`, `<nav>`, `<th scope="col">`), never nest `<Button>` inside `<Link>`, wire `<Field htmlFor>`, add `aria-label` on icon-only buttons, and render explicit loading/empty/error states.

---

## 10. Testing, Docs & CI Gates

| Suite | Pattern | Scope |
|---|---|---|
| Unit | `tests/unit/*.test.ts(x)` | Pure logic, validation, RBAC, UI components (jsdom + Testing Library) |
| Integration | `tests/*.integration.test.ts` | Real DB (PGlite / PostgreSQL), routes, auth isolation, links, loaders |
| Workflow | `tests/workflows/*.workflow.test.ts` | Saga execution, retries, timeouts, LIFO compensation, crash recovery |

- Verify real DB invariants against PGlite/PostgreSQL; clean up timers, temp dirs, and kernels in `afterEach`/`finally`.
- Document implemented behavior only; sync `apps/docs/content/docs/concepts/stability-policy.mdx` whenever public `@zay/*` root exports change.
- Keep MDX frontmatter `title:` and `##` headings short (2–4 words, ~≤30 chars, zero emojis).

```bash
pnpm format:check
pnpm lint
pnpm check:imports
pnpm check:tests
pnpm build
pnpm typecheck
pnpm test:all
```
