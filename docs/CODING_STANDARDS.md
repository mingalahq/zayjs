# ZayJS Coding Standards

Authoritative TypeScript standards for `packages/`, `plugins/`, `apps/`, and custom modules.

**Stack**: Node.js 22+ · TypeScript 5.7 (`strict`, ESM) · pnpm · Hono · Drizzle ORM · PostgreSQL / PGlite · Better Auth · Zod · React 19 · TanStack Query · Vite · Next.js 15 · Base UI · Tailwind CSS v4 · Vitest · Biome.

---

## 1. Non-Negotiables

- **Explicit over clever**: Favor flat guard clauses, descriptive names, and readable flow.
- **No hardcoded environment or hosting assumptions**: Zero `http://localhost:...` literals, zero direct `process.env.*` in runtime `src/` (use `@zay/config`), and zero hosting-specific code (`VERCEL`, `onrender.com`).
- **Strict boundaries**: Acyclic imports, downward dependency direction, and zero `@zay/*/internal` leaks (enforced by `pnpm check:imports`).
- **Domain isolation**: Never join another module's Drizzle tables directly; use `defineLink` + `RemoteQueryEngine`.
- **Server-authoritative commerce**: Validate all untrusted input with Zod; never trust client prices, totals, roles, or actor IDs.
- **No silent error swallowing**: Never use empty `catch {}` or `.catch(() => {})`.
- **Verify before claiming done**: Run format, lint, import checks, typecheck, build, and tests.
- **Pragmatic abstraction**: Extract shared code when several consumers genuinely share a responsibility, never to satisfy line-count limits or hypothetical future needs.
- **Judgment over dogma**: Judge ternaries, generics, memoization, and helpers by clarity and context; do not ban them outright.
- **Validate at boundaries**: Validate untrusted data where it enters the system and trust internal TypeScript contracts after that, instead of repeating runtime guards.

---

## 2. Layout & Naming

### Monorepo Ownership

| Location       | Owns                                                                                                                                                                     | Entry Points                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `packages/*`   | Core libraries & SDKs (`@zay/types`, `@zay/config`, `@zay/utils`, `@zay/db`, `@zay/core`, `@zay/module-sdk`, `@zay/admin-sdk`, `@zay/js-sdk`, `@zay/ui`, `create-zay-*`) | `src/index.ts` (public), `src/internal.ts` (internal)                      |
| `plugins/*`    | Official infrastructure plugins (`@zay/queue-bullmq`, etc.)                                                                                                              | `src/index.ts`, optional `src/admin.tsx`                                   |
| `apps/*`       | Hosts & UIs (`@zay/server`, `@zay/admin`, `@zay/storefront`, `@zay/docs`)                                                                                                | `src/features/<domain>/{api,schemas,hooks,components,pages}`               |
| Custom modules | Business domains built on `@zay/module-sdk`                                                                                                                              | `src/{index,schema,service,routes}.ts`, optional `src/admin.tsx`, `tests/` |

### File Naming & Test Placement

- **Modules & utilities**: `kebab-case.ts` (`module-loader.ts`, `response-helpers.ts`, `exchange-and-claim-workflows.ts`).
- **`@zay/core` domains** (`packages/core/src/modules/<module>/`): Domain-prefixed kebab-case: `<module>-service.ts`, `<module>-routes.ts` (or `<sub-domain>-routes.ts`), `<module>-schemas.ts`. Never use bare `service.ts`/`routes.ts`/`schemas.ts` or dot-separated `<name>.routes.ts`.
- **React components**: `PascalCase.tsx` in apps (`ProductDetailPage.tsx`); `kebab-case.tsx` in `@zay/ui` (`data-table.tsx`).
- **Tests**: Always under `tests/` (`tests/unit/*.test.ts(x)`, `tests/*.integration.test.ts`, `tests/workflows/*.workflow.test.ts`). Never colocate `*.test.ts` inside `src/`.
- **Responsibility names**: Name files after domain roles, never milestones (`parity.ts`, `ext.ts`, `misc.ts`).

### Identifiers & Function Verbs

| Element                      | Convention                   | Examples                               |
| ---------------------------- | ---------------------------- | -------------------------------------- |
| Variables / functions        | `camelCase` (verb-first)     | `registeredModules`, `resolveModule()` |
| Classes / types / interfaces | `PascalCase`                 | `ModuleLoader`, `ZayKernelOptions`     |
| Constants                    | `UPPER_SNAKE_CASE`           | `DEFAULT_TIMEOUT_MS`                   |
| Booleans                     | `is`, `has`, `can`, `should` | `isInitialized`, `hasPermissionMatch`  |
| Collections                  | Plural nouns                 | `loadedPlugins`, `shippingOptions`     |
| Generics                     | Descriptive `T*`             | `TInput`, `TOutput`, `TRouter`         |

Standard verbs: `assert*` (throw on failure), `validate*` (check/parse), `to*`/`from*` (convert), `get*`/`extract*`/`find*`/`list*` (read), `parse*`/`normalize*` (shape), `create*`/`define*`/`build*` (construct), `initialize*`, `register*`/`unregister*`, `resolve*`/`load*`/`unload*`, `execute*`, `log*`, `cleanup*`/`dispose*`, `start*`/`stop*`/`destroy*`.

Avoid vague internal names: use `nonCritical` over `bestEffort`, `extractedPayload` over `unwrapped`, and specific roles (`registry`, `resolver`, `loader`) over generic `manager`/`handler`/`data` (HTTP `{ data, meta }` and React `handle*` are fine).

Rename deliberately, by tier:

- **Public API names** (`@zay/*` root exports): Stable, intuitive, domain-focused. Avoid unnecessary `Zay` prefixes on generic utilities. Preserve backward compatibility unless a breaking change is approved.
- **Internal implementation names** (`@zay/*/internal`, private helpers, locals): Precise and responsibility-oriented.
- **Domain terminology**: Consistent across packages, plugins, apps, tests, and docs.

### Repository Method Semantics

```ts
findById(id: string): Promise<T | null>; // null when absent
getById(id: string): Promise<T>;         // returns T or throws documented error
list(filters?: F): Promise<T[]>;         // returns array (never null/undefined)
create(input: CreateInput): Promise<T>;  // returns created entity
update(id: string, input: UpdateInput): Promise<T | null>;
delete(id: string): Promise<boolean>;    // documents missing-resource behavior
```

---

## 3. TypeScript & Control Flow

- Keep `"strict": true` everywhere; never weaken compiler flags.
- Avoid `any` and unnecessary `as` casts; use `unknown` at untrusted boundaries and narrow with Zod or type guards.
- Use `import type` for type-only imports; declare explicit return types on exported public functions.
- Always use `{}` braces for control-flow blocks (`if`/`else`/`for`/`while`, Biome `style/useBlockStatements`).
- Use guard clauses and early returns; avoid redundant `else` after `return`/`throw`.
- Avoid nested ternaries (`style/noNestedTernary`) and inline ternaries inside error constructors or log calls.
- Separate distinct logical steps with a **single blank line** (never multiple consecutive blank lines).
- Prefer discriminated unions, generic helpers, or closures over type assertions, and use generics only when they relate inputs to outputs.
- Model optional (`?:`) and nullable (`| null`) fields consistently with the Drizzle and DTO contracts; keep internal helper types unexported.
- Give each function and service one cohesive responsibility. Keep business rules in domain services and workflows, not in route handlers or React components.
- Use an options object when a function takes several independent optional parameters.
- Do not add pass-through wrappers or abstract simple, one-off conditions. Move repeated conditional logic into a named helper.
- Do not put blank lines inside continuous expressions, short object literals, or tightly coupled statements.

Compute messages before throwing instead of nesting ternaries in the constructor:

```ts
// Prefer: explicit braced control flow before throwing
function getKernelStartRejectionMessage(state: Exclude<KernelState, "created">): string {
  if (state === "starting") {
    return "Kernel startup is already in progress";
  }
  if (state === "running") {
    return "Kernel is already running";
  }
  return "Cannot restart a stopped or failed kernel; create a new kernel instance";
}

if (state !== "created") {
  throw new KernelLifecycleError(state, "start", getKernelStartRejectionMessage(state));
}
```

Separate distinct steps with one blank line:

```ts
// Prefer: single blank line separating distinct logical steps
const order = await orderService.retrieve(orderId);

if (!order) {
  throw new ZayHttpError(404, "NOT_FOUND", "Order not found");
}

const items = await itemService.list(orderId);

return { order, items };
```

---

## 4. Imports & Package Boundaries

| Category               | Convention              | Example                                                 |
| ---------------------- | ----------------------- | ------------------------------------------------------- |
| External package       | Package specifier       | `import { Hono } from "hono";`                          |
| Cross-package          | Workspace public export | `import { respond } from "@zay/module-sdk";`            |
| Same-package cross-dir | Package `#*` subpath    | `import { requirePermission } from "#rbac/middleware";` |
| Same-app cross-dir     | App `@/*` alias         | `import { adminSdk } from "@/shared/api/client";`       |
| Sibling files          | Relative `.js` (ESM)    | `import { OrderService } from "./order-service.js";`    |

Hard rules (enforced by `pnpm check:imports`):

- Never use deep relative paths (`../../+` in `src/`).
- Never import `@zay/core/internal` or `@zay/db/internal` from `apps/*`, `plugins/*`, or custom modules.
- Never self-import a package's own root entry point.
- Zero circular dependencies across packages, plugins, and apps.
- Leaf packages (`@zay/types`, `@zay/config`, `@zay/utils`, `@zay/ui`) must have zero `@zay/*` dependencies.
- Dependency direction flows strictly downward: `apps/*` / `plugins/*` → public SDKs & `@zay/core` → `@zay/db` → leaf packages.

---

## 5. Architecture & Lifecycle

- **Core** (`@zay/core`, `@zay/db`): Reusable commerce engine only — never merchant-specific business rules.
- **Official Plugins** (`plugins/*`): Infrastructure adapters via `definePlugin` using public contracts only.
- **Custom Modules** (`@zay/module-sdk`): Business domains via `defineModule` owning `mod_<slug>_*` tables, services, routes, and `@zay/admin-sdk` UI extensions.
- **Explicit lifecycle states**: Model runtime states (`"created" | "starting" | "running" | "stopping" | "stopped" | "failed"`), reject invalid transitions, roll back partial boot in reverse order, and make `shutdown()` idempotent.
- **Safe teardown**: Wrap teardown callbacks in `try { await fn(); } catch (err) { ... }` so sync throws cannot break rollback.
- **Explicit migrations**: Never auto-run DB migrations during normal HTTP startup; use `pnpm db:migrate` / `applyModuleMigrations`.
- **Cross-module communication**: Use `defineLink` + `RemoteQueryEngine`, service contracts, or domain events.
- **Startup and shutdown**: `start()` must reject invalid transitions, and `shutdown()` / `teardown()` must also be safe under concurrent calls.

---

## 6. Database & Money

- **Minor-unit integers**: Store all monetary amounts as integers (`cents`, whole `MMK`/`JPY`, thousandths for `KWD`/`BHD`). Format and convert with `@zay/utils` (`toMinorAmount`, `toMajorAmount`, `formatCurrencyAmount`) instead of floating-point math.
- **Transactions & locking**: Wrap multi-write invariants in `db.transaction(...)`, lock mutable money/stock/order rows with `.for("update")`, guard state transitions atomically in SQL (`WHERE id = $1 AND status = '...'`), and never perform external HTTP/payment calls inside a transaction.
- **Persistence errors**: Map DB driver failures at the repository boundary (`UniqueConstraintViolationError`, `ForeignKeyViolationError`, `SerializationFailureError`); keep domain errors (`InsufficientInventoryError`) separate.
- **Query discipline**: Use SQL-level `listPaginated` (`LIMIT`/`OFFSET`/`COUNT(*)`), batch lookups with `inArray`/`findByIds` (no N+1 loops), escape `ILIKE` wildcards (`%`, `_`, `\`), and never interpolate raw SQL (`sql.raw`).
- **Migrations**: Prefer additive migrations; never edit an already-applied migration.
- **Bounded reads**: Never load whole domain tables (products, customers, orders) to fill a dropdown, and bound query depth and fan-out (`RemoteQueryLimitError`).
- **Module migrations**: They are checksum-verified and run under a PostgreSQL advisory lock.

---

## 7. HTTP, Auth & Extension Security

### Transport & Envelopes

- Keep route handlers thin: parse (`parseJsonBody(c, schema)`) → authorize → call service/workflow → return via `respond.*`.
- Always return `respond.ok`, `respond.created`, `respond.noContent`, `respond.list`, or `respond.error` from `@zay/module-sdk` (never raw `c.json()`).
- Keep REST responses and `@zay/js-sdk` types synchronized in the same change.
- Support `Idempotency-Key` on mutation routes where retries could duplicate charges or reservations.
- Validate bodies, path params, query strings, plugin configs, and webhook payloads with Zod on the server.
- Treat public exports, HTTP shapes, env vars, and plugin/module manifests as compatibility contracts.

```ts
return respond.ok(c, payload);
return respond.created(c, created);
return respond.noContent(c);
return respond.list(c, items, { limit, offset, count });
return respond.error(c, error);
```

### Auth, RBAC & Webhooks

- Keep Better Auth sessions isolated: Admin (`/auth/admin/*`) vs Customer (`/auth/store/*`). Block public `/auth/admin/sign-up/*` (`403`).
- Guard every `/admin/*` route with `requirePermission(...)` or `requireModulePermission(...)`.
- System RBAC roles (`isSystem`) are immutable — reject updates and deletes server-side.
- Verify webhook signatures (`HMAC-SHA256`, 300s default replay tolerance) and `PaymentProvider.verifyWebhookSignature` with dedicated rate limiting and opaque error responses.
- Protect outbound webhooks against SSRF (`assertSafeWebhookUrl` / `assertSafeWebhookDestination` + `redirect: "error"`).
- Never log or return secrets, Redis credentials, SQL statements, or stack traces.

### Module & Plugin Isolation (`extension-security.ts`)

- Pass scoped RBAC, provider, event bus, cron, and public-config facades to extensions — never raw kernel internals.
- Enforce fail-closed `401` on extension admin routes, `^mod_` `tablePrefix`, and hardened SQL scope guards (blocking CTEs, schema escapes, dynamic SQL).
- Enforce workspace-contained module resolution + valid npm specifiers, reserved core/kernel route protection, provider contract validation, `RemoteQueryEngine` prototype-key guards, and event/cron/workflow isolation.

---

## 8. Errors, Logging & Workflows

- **Propagate fatal errors**: Never silence failures in DB writes, transactions, workflow steps, or module/plugin startup.
- **Non-critical side effects**: Log intentionally non-fatal failures with `logNonCriticalError(scope, error, logger)` from `#kernel/logger`.
- **Structured logging**: Use `ZayLogger` (`info`, `warn`, `error`) with actionable context (`requestId`, resource ID, `getDiagnosticMessage(err)` from `#kernel/diagnostics` in `@zay/core`) — zero direct `console.*` in `@zay/core` or `plugins/*`.
- **UI error sanitization**: Format user-facing errors with `getUserErrorMessage` / `formatActionError` from `@zay/utils`.
- **Async & resources**: Never leave floating promises; release DB clients, locks, timers, and `AbortController`s in `finally`.
- **Saga workflows (`WorkflowEngine`)**: Use deterministic steps, reverse-order (LIFO) compensations, preserved cause errors, explicit timeouts/retries, and transactional outbox publishing for domain events.
- **Convert errors at boundaries**: Map database and domain errors to HTTP errors at the transport boundary, not at every call layer.
- **At-least-once delivery**: Write critical domain events to the outbox in the same transaction as the domain change, and make subscribers and webhook consumers idempotent.

---

## 9. Frontend & UI (`@zay/ui`, Admin, Storefront)

- **UI layering**: Use Tailwind in apps primarily for **layout** (`flex`, `grid`, `gap-*`, `space-y-*`, responsive breakpoints). Keep visual styling in `@zay/ui` primitives (`IconButton`, `IconBox`, `SearchInput`, `Chip`, `Surface`, `KeyValueRow`, `Heading`, `Text`) and `@theme inline` tokens in `@zay/ui/tokens.css`. Keep domain logic out of `@zay/ui`.
- **Flex & responsive safety**: Always put `shrink-0` on fixed-size icons/thumbnails inside flex rows and `min-w-0` on text/ID children so nothing squashes or overflows on `360px` screens.
- **Resilient product images**: Handle `onError` (`failedSrc === src`) on every product `<img>` (Storefront `ProductImage`, Admin `ProductThumbnail` / `ProductDetailPage` / `ProductThumbnailField`) to render a clean fallback placeholder instead of a broken image icon.
- **Server state & forms**: Use TanStack Query with centralized `queryKeys` (no `useState` + `useEffect` mirrors), `react-hook-form` + `zodResolver` for all forms, `DatePicker` instead of `<input type="date">`, and `Select` backed by `@zay/utils` `COUNTRY_OPTIONS` / `CURRENCY_OPTIONS` instead of raw ISO2 text inputs.
- **System roles UI**: Treat `isSystem` roles as read-only (`View Matrix`) and evaluate wildcard permission grants (`*`, `<resource>:*`).
- **Search & pagination**: Use server-side pagination (`useListParams` + `DataTable` in Admin; `useInfiniteQuery` in Storefront) and `Combobox filterMode="server"` for unbounded entities.
- **Accessibility**: Use semantic HTML (`<main>`, single `<h1>`, `<nav>`, `<th scope="col">`), never nest `<Button>` inside `<Link>`, wire `<Field htmlFor>`, add `aria-label` on icon-only buttons, and render explicit loading/empty/error states.
- **Derived state**: Compute derived values during render instead of syncing them in `useEffect`. Use `useMemo` / `useCallback` only for memoized children, context values, or expensive work.
- **Form safety**: Show inline validation alongside server validation and prevent double submission while a mutation is pending.
- **Keyboard and color**: Support keyboard navigation and visible focus, add ARIA only when native semantics are not enough, and never rely on color alone to show state.

---

## 10. Testing, Docs & CI Gates

### Test Suites

| Suite       | Pattern                              | Scope                                                                 |
| ----------- | ------------------------------------ | --------------------------------------------------------------------- |
| Unit        | `tests/unit/*.test.ts(x)`            | Pure logic, validation, RBAC, UI components (jsdom + Testing Library) |
| Integration | `tests/*.integration.test.ts`        | Real DB (PGlite / PostgreSQL), routes, auth isolation, links, loaders |
| Workflow    | `tests/workflows/*.workflow.test.ts` | Saga execution, retries, timeouts, LIFO compensation, crash recovery  |

- Test real DB invariants against PGlite/PostgreSQL; keep tests deterministic (clean up timers, temp dirs, kernels).
- Never weaken assertions or skip tests to hide regressions.
- Test observable behavior and failure paths, not private implementation details. Avoid wall-clock sleeps.
- Mocked repositories do not replace integration tests.
- Assert `401`/`403` and invalid input (`400`) for security-sensitive routes.

### Documentation

- Document implemented behavior only; sync `apps/docs/content/docs/concepts/stability-policy.mdx` whenever public `@zay/*` root exports change.
- Keep MDX frontmatter `title:` and `##` headings short (2–4 words, ~≤30 chars, zero emojis).
- Keep package, plugin, and app `README.md` files and `apps/docs/` accurate. `apps/docs/scripts/verify-docs.mjs` must pass.

### Performance

- Add caching only with a documented invalidation or TTL strategy.
- Do not trade readability for micro-optimizations without profiling evidence.

### Required CI Gates

```bash
pnpm format:check
pnpm lint
pnpm check:imports
pnpm check:tests
pnpm build
pnpm typecheck
pnpm test:all
```

Do not bypass failing gates by weakening TypeScript config, disabling Biome rules without explanation, or deleting meaningful tests.
