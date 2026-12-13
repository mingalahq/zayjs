# ZayJS Coding Standards

Authoritative TypeScript engineering standards for the ZayJS monorepo (`packages/`, `plugins/`, `apps/`, and custom business modules).

**Stack**: Node.js 22+ · TypeScript 5.7 (`strict: true`, ESM) · pnpm 8+ · Hono · Drizzle ORM · PostgreSQL 18 / PGlite · Better Auth · Zod · React 19 · TanStack Query · Vite · Next.js 15 · Base UI · Tailwind CSS v4 · Vitest · Biome.

---

## 1. Core Engineering Principles

1. **Explicit over clever**: Favor clear, readable execution flow over compressed expressions or hidden conventions.
2. **Descriptive over brief**: Use accurate, domain-grounded names rather than cryptic abbreviations.
3. **Pragmatic abstraction**: Extract shared code when multiple consumers genuinely share a responsibility—never to satisfy arbitrary line-count limits or hypothetical future needs.
4. **Judgment over dogma**: Legitimate language features (ternaries, generics, memoization, helper abstractions) are evaluated by clarity and context, not banned categorically.
5. **Minimal unnecessary defensive code**: Validate untrusted data at system boundaries; trust internal TypeScript contracts inside the boundary rather than repeating redundant runtime guards everywhere.
6. **Production correctness**: Preserve transaction boundaries, handle failures deliberately, and optimize for maintainability and debugging over fewer lines of code.

---

## 2. File and Directory Organization

Respect the monorepo ownership layout:

| Directory | Ownership | Entry Points |
|---|---|---|
| `packages/*` | Shared framework libraries (`@zay/types`, `@zay/config`, `@zay/utils`, `@zay/db`, `@zay/core`, `@zay/module-sdk`, `@zay/admin-sdk`, `@zay/js-sdk`, `@zay/ui`, `create-zay-*`) | `src/index.ts` (public), `src/internal.ts` (framework-internal only where applicable) |
| `plugins/*` | Official infrastructure plugins (`@zay/queue-bullmq`, etc.) | `src/index.ts` (and optional `src/admin.tsx`) |
| `apps/*` | Runtime hosts & UIs (`@zay/server`, `@zay/admin`, `@zay/storefront`, `@zay/docs`) | Feature-based folders (`src/features/<domain>/{api,hooks,components,pages}`) + `src/shared/` |
| Custom modules | Private or public business domains built on `@zay/module-sdk` | `src/{index,schema,service,routes}.ts`, optional `src/admin.tsx`, `tests/` |

File naming conventions:

- Non-component TypeScript modules and directories: `kebab-case` (`module-loader.ts`, `catalog-taxonomy.repository.ts`).
- React component files in apps: `PascalCase.tsx` (`ProductDetailPage.tsx`); UI library files in `@zay/ui`: `kebab-case.tsx` (`data-table.tsx`).
- Tests: `*.test.ts(x)` (unit), `*.integration.test.ts` (integration), `*.workflow.test.ts` (Saga workflows).
- Name files after their **domain responsibility**, never after temporary project milestones (e.g., avoid `parity.ts`, `ext.ts`, `misc.ts`).

---

## 3. Naming Conventions and Semantic Accuracy

| Element | Convention | Example |
|---|---|---|
| Variables & functions | `camelCase` (verb-first for functions) | `registeredModules`, `resolveModule()` |
| Classes, types, interfaces | `PascalCase` | `ModuleLoader`, `ZayKernelOptions` |
| Constants | `UPPER_SNAKE_CASE` | `DEFAULT_TIMEOUT_MS` |
| Booleans | `is`, `has`, `can`, `should` | `isInitialized`, `hasPermission` |
| Collections | Plural nouns | `loadedPlugins`, `shippingOptions` |
| Generic parameters | Descriptive `T*` names | `TInput`, `TOutput`, `TRouter` |

### 3.1 Standard Function Vocabulary

| Concern | Prefix / Verb | Example |
|---|---|---|
| Boolean check | `is`, `has`, `can`, `should` | `isValidHandle`, `hasPermissionMatch` |
| Assertion | `assert` | `assertKernelState` |
| Validation | `validate` | `validateModuleManifest` |
| Conversion | `to`, `from` | `toMinorUnits`, `toPersistenceError` |
| Extraction / lookup | `get`, `extract`, `find`, `list` | `getErrorMessage`, `extractResponsePayload`, `findById`, `listOrders` |
| Parsing / normalization | `parse`, `normalize` | `parseJsonBody`, `normalizeRoutePath` |
| Creation / declaration | `create`, `define`, `build` | `createZayKernel`, `defineModule`, `buildOpenApiSpec` |
| Initialization | `initialize` | `initializeProviders` |
| Registration | `register`, `unregister` | `registerModule`, `unregisterProvider` |
| Resolution / loading | `resolve`, `load`, `unload` | `resolveProvider`, `loadModule` |
| Execution | `execute` | `executeWorkflow` |
| Logging | `log` | `logNonCriticalError` |
| Cleanup | `cleanup`, `dispose` | `cleanupPartialBoot`, `disposeResources` |
| Lifecycle | `start`, `stop`, `destroy` | `startKernel`, `stopWorker` |

### 3.2 Three-Tier Naming Discipline

Distinguish deliberately between naming tiers instead of performing mechanical renames:

- **Public API names** (`@zay/*` root exports): Stable, intuitive, domain-focused. Avoid unnecessary `Zay` prefixes on generic utilities. Preserve backward compatibility unless a breaking change is approved.
- **Internal implementation names** (`@zay/*/internal`, private helpers, locals): Precise and responsibility-oriented.
- **Domain terminology**: Consistent across packages, plugins, apps, tests, and docs.

Review and tighten vague or misleading internal identifiers:

- `bestEffort` → `nonCritical` when describing failure impact (`logNonCriticalError`).
- `unwrapped` → `extractedPayload` / `extractedData` or a domain-specific name.
- Generic `data`, `handler`, `manager`, `process` → specify actual responsibility (`registry`, `resolver`, `loader`, `parse`, `validate`, `transform`, `execute`), while preserving `{ data, meta }` HTTP envelopes and idiomatic React `handle*` UI callbacks.
- Keep `options` when it genuinely represents configuration options.

### 3.3 Repository Method Semantics

```ts
findById(id: string): Promise<T | null>; // null when absent
getById(id: string): Promise<T>;         // returns T or throws documented error
list(filters?: F): Promise<T[]>;         // returns array (never null/undefined)
create(input: CreateInput): Promise<T>;  // returns created entity
update(id: string, input: UpdateInput): Promise<T | null>;
delete(id: string): Promise<boolean>;    // documents missing-resource behavior
```

---

## 4. Clean Code, Functions, and Conditional Logic

### 4.1 Function and Service Design

- Give each function and service one cohesive responsibility; do not split simple, readable functions merely to satisfy a line-count target.
- Keep business rules in domain services and workflows, not in Hono route handlers or React components.
- Use an options object when a function accepts multiple independent optional parameters.
- Do not create pass-through wrappers or premature abstractions—extract a helper only when it clarifies domain intent or removes meaningful duplication.

### 4.2 Conditional Logic and Control Flow

1. **Always use braces (`{}`) for control-flow blocks** (`if` / `else if` / `else`, `for`, `for...of`, `for...in`, `while`, `do...while`) — never omit braces even for single-statement early returns, throws, `continue`, or `break`. Enforced by Biome (`style/useBlockStatements: "error"`). Do not add redundant `else` blocks after `return` or `throw`.
2. **Use guard clauses and early returns** to keep the happy path flat and reduce indentation.
3. **Prefer explicit `if` statements over nested ternaries**, especially in framework infrastructure and lifecycle logic. Simple, single-level ternaries (`const dir = isDesc ? "DESC" : "ASC"`) are acceptable when immediately clear.
4. **Avoid inline conditional expressions inside error constructors, logging calls, and complex function arguments**—compute the value first or delegate to a named helper.
5. **Extract repeated conditional logic** into named, reusable helpers (e.g., `getErrorMessage(err)` from `@zay/utils`).
6. **Do not abstract simple, one-off conditions unnecessarily.**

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

```ts
// Avoid: nested ternary inside an error constructor
if (state !== "created") {
  throw new KernelLifecycleError(
    state,
    "start",
    state === "starting" ? "Already starting" : state === "running" ? "Already running" : "Stopped",
  );
}
```

### 4.3 Statement Spacing and Vertical Readability

Group closely related statements together and separate distinct logical operations with a single blank line across all apps, packages, plugins, CLI, and tests:

1. **Separate independent operations**: Insert a single blank line between variable/data retrieval and subsequent processing, guard clauses and main logic, distinct conditional blocks or loops, validation and execution, and state changes and response construction.
2. **Avoid excessive spacing**: Do not insert blank lines inside continuous expressions, short object literals, simple parameter lists, or tightly coupled statements, and never use multiple consecutive blank lines.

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

## 5. TypeScript Type Safety

- Keep `"strict": true` across all `tsconfig.json` files; never weaken compiler flags to silence errors.
- Avoid `any`. Use `unknown` at untrusted boundaries (JSON parsing, external webhooks, dynamic imports) and narrow with Zod schemas or type guards before use.
- Avoid unnecessary type assertions (`as Foo`, `as never`, `as unknown as`); prefer discriminated unions, generic helpers, or closures that preserve type narrowing.
- Use `import type` for type-only imports (`verbatimModuleSyntax`-friendly and safe for ESM bundling).
- Model optional (`?:`) and nullable (`| null`) fields explicitly and consistently with Drizzle/DTO contracts.
- Declare explicit return types on exported public functions and keep internal helper types unexported.
- Use generics only when they express a real relationship between inputs and outputs.

---

## 6. Imports and Dependency Boundaries

| Import Category | Convention | Example |
|---|---|---|
| External package | Package specifier | `import { Hono } from "hono";` |
| Cross-package | Workspace public export | `import { respond } from "@zay/module-sdk";` |
| Same-package cross-folder | Package-local `#*` import | `import { requirePermission } from "#rbac/middleware";` |
| Same-app cross-folder | App-local `@/*` alias | `import { adminSdk } from "@/shared/api/client";` |
| Sibling files | Short relative `.js` import (ESM) | `import { OrderService } from "./service.js";` |

Boundary rules (enforced statically by `pnpm check:imports`):

- Never use deep relative paths (`../../../`).
- Never import `@zay/core/internal` or `@zay/db/internal` from `apps/*`, `plugins/*`, or custom modules.
- Never import a package's own root entry from inside that package.
- Zero circular dependencies across packages, plugins, and apps.
- Dependency direction flows strictly downward: `apps/*` / `plugins/*` → public SDKs (`@zay/module-sdk`, `@zay/admin-sdk`, `@zay/js-sdk`, `@zay/ui`) & `@zay/core` → `@zay/db` → `@zay/types` / `@zay/utils` / `@zay/config`.

---

## 7. Framework Architecture and Lifecycle Management

### 7.1 Architectural Ownership and Module Isolation

- **Core (`@zay/core`, `@zay/db`)**: Reusable commerce engine, kernel lifecycle, providers, workflows, RBAC, and built-in commerce domains—never project-specific business logic.
- **Official Plugins (`plugins/*`)**: Infrastructure integrations (`definePlugin`) extending providers, queues, caches, or events through public contracts.
- **Custom Modules (`@zay/module-sdk`)**: Project-specific or publishable business domains (`defineModule`) owning prefixed tables (`mod_<slug>_*`), services, routes, and `@zay/admin-sdk` UI extensions without modifying Core.
- **Cross-module communication**: Never join another module's internal Drizzle tables directly. Use `defineLink` + `RemoteQueryEngine`, service contracts, or domain events.

### 7.2 Explicit Lifecycle Transitions

- Model runtime states explicitly (e.g., `KernelState`: `"created" | "starting" | "running" | "stopping" | "stopped" | "failed"`).
- Make `start()` reject invalid transitions and roll back partially started subsystems in reverse order on failure.
- Make `shutdown()` / `teardown()` idempotent and safe under concurrent calls.
- Wrap sync-or-async teardown callbacks in `try { await fn(); } catch (err) { ... }` rather than `Promise.resolve(fn()).catch(...)`, so synchronous throws inside teardown cannot escape rollback or mask the original failure.
- Never run database migrations automatically during normal HTTP server startup; keep migrations explicit and auditable (`pnpm db:migrate` / `applyModuleMigrations`).

---

## 8. Database, Money Math, and Data Integrity

- **Money & currency**: Store all monetary amounts as integers in minor units (`cents`, whole `MMK`/`JPY`, thousandths for `KWD`/`BHD`). Use `@zay/utils` (`toMinorUnits`, `fromMinorUnits`, `formatCurrency`) rather than floating-point currency math.
- **Transactions**: Wrap multi-write invariants (e.g., stock reservation + order creation + outbox enqueue) in a single transaction. Never trigger irreversible external calls before a transaction commits.
- **Persistence errors**: Map driver failures at the repository boundary using `@zay/db` persistence errors (`UniqueConstraintViolationError`, `ForeignKeyViolationError`, `SerializationFailureError`, etc.). Keep domain outcomes like `InsufficientInventoryError` separate.
- **Migrations**: Never edit already-applied migrations; module migrations are checksum-verified and executed under a PostgreSQL advisory lock.
- **Query discipline**: Paginate large collections, avoid N+1 queries (batch via `findByIds` / `RemoteQueryEngine`), and never load entire domain tables (products, customers, orders) to populate UI dropdowns.

---

## 9. HTTP API, Security, and Public Interface Design

### 9.1 Route Structure and Envelopes

Route handlers are thin transport adapters: parse → validate (Zod) → authorize → call service/workflow → return via `respond`.

```ts
return respond.ok(c, payload);
return respond.created(c, created);
return respond.noContent(c);
return respond.list(c, items, { limit, offset, count });
return respond.error(c, error);
```

- Always use `respond.*` from `@zay/module-sdk` (or `@zay/core`)—never hand-roll ad-hoc response envelopes.
- Keep public REST responses and `@zay/js-sdk` types synchronized. Treat public exports, HTTP shapes, env vars, and plugin/module manifests as compatibility contracts.

### 9.2 Security Boundaries

- Validate all untrusted input (bodies, path params, query strings, plugin configs, external webhook payloads) with Zod on the server.
- Maintain strict Better Auth isolation between Admin (`/auth/admin/*`) and Customer (`/auth/store/*`) sessions.
- Guard every `/admin/*` endpoint with `requirePermission(rbac, "<resource>:<action>")` or `requireModulePermission(...)`.
- Never trust client-supplied prices, totals, roles, or actor IDs.
- Support `Idempotency-Key` on mutation endpoints where duplicate retries could double-charge or double-reserve.
- Verify webhook signatures (HMAC-SHA256) and never expose secrets, SQL statements, or stack traces in HTTP responses or logs.

---

## 10. Error Handling and Logging

- **Propagate fatal errors**: Never silently swallow failures in database writes, transactions, workflow steps, module/plugin startup, or required external calls.
- **No silent empty catches**: Avoid `.catch(() => {})` and empty `catch {}` blocks.
  - For intentionally non-fatal side effects (audit notes, secondary notifications, non-critical cleanup), log via `logNonCriticalError(scope, error, logger)` from `#kernel/logger` (or equivalent structured logger) so failures stay visible without breaking the main flow.
- **Convert errors at boundaries**: Map database/domain errors into structured HTTP errors at the transport boundary rather than re-wrapping at every call layer.
- **Structured logging**: Use `ZayLogger` (`info`, `warn`, `error`) with actionable context (`requestId`, module/plugin name, resource ID, `getErrorMessage(err)`). Never log passwords, tokens, API keys, or secrets.
- **User-facing messages**: Sanitize errors shown in UIs using `getUserErrorMessage` / `formatActionError` from `@zay/utils`.

---

## 11. Async Operations, Workflows, and Resource Management

- Never leave floating promises; `await` async calls or explicitly handle rejections.
- Always release acquired resources (dedicated DB clients, advisory locks, timers, event listeners, AbortControllers) in `finally` blocks.
- **Saga workflows (`WorkflowEngine`)**:
  - Keep steps deterministic and independently testable with explicit input/output types.
  - Define reverse-order (LIFO) compensations for reversible steps and preserve the original cause error when compensation runs.
  - Configure timeouts and bounded retries deliberately.
- **Durable events & webhooks**:
  - Enqueue critical domain events transactionally in the outbox alongside the domain write.
  - Design subscribers and webhook consumers for at-least-once delivery (idempotent handling).

---

## 12. React and Application Development (`apps/admin`, `apps/storefront`, `@zay/ui`)

- **Shared UI foundation**: Build on `@zay/ui` primitives, overlays, forms, data-display, layout, feedback (`useToast`), and `@zay/ui/commerce` components with `--zay-*` theme tokens. Keep domain logic out of `@zay/ui`.
- **State & data fetching**:
  - Use TanStack Query with centralized query keys (`queryKeys`) for server state; avoid copying server data into redundant `useState` + `useEffect` mirrors.
  - Derive computed values during render rather than syncing them in `useEffect`.
  - Apply `useMemo` / `useCallback` when stabilizing props for memoized children, context values, or expensive calculations—not mechanically on every expression.
- **Forms & selection UX**:
  - Associate labels with inputs, show inline field validation alongside server validation, prevent double-submit while mutations are pending, and render explicit loading/empty/error states.
  - Use client-side filtering only for bounded configuration lists (countries, currencies, roles); use server-side search and pagination (`Combobox filterMode="server"`) for unbounded domain entities (products, variants, customers, orders).
- **Accessibility**: Use semantic HTML, keyboard navigation, visible focus states, and ARIA attributes when native semantics are insufficient; never rely on color alone to communicate state.

---

## 13. Testing and Maintainability

Tests verify observable behavior and failure paths rather than private implementation details.

| Suite | Filename Pattern | Purpose |
|---|---|---|
| Unit | `*.test.ts(x)` | Pure utilities, validation, dependency sorting, RBAC matching, UI components (jsdom + Testing Library) |
| Integration | `*.integration.test.ts` | Real DB repositories (PGlite / PostgreSQL), HTTP routes, auth isolation, links, `RemoteQueryEngine`, plugin/module loading |
| Workflow | `*.workflow.test.ts` | End-to-end Saga execution, retries, timeouts, LIFO compensation, crash recovery |

Rules:

- Verify real database behavior (constraints, transactions, rollbacks, concurrency) against PGlite or PostgreSQL—mocked repositories do not replace integration tests.
- Keep tests deterministic: avoid arbitrary wall-clock sleeps, clean up timers/temp dirs/kernels in `afterEach`/`finally`, and include unauthorized (`401`/`403`) and invalid-input (`400`) assertions for security-sensitive routes.
- Never weaken assertions or skip tests to hide regressions.

---

## 14. Performance and Avoiding Unnecessary Complexity

- Prevent structural bottlenecks during design: paginate large lists, eliminate N+1 queries, bound query depth/fan-out (`RemoteQueryLimitError`), and release handles on shutdown.
- Introduce caching only with a documented invalidation or TTL strategy.
- Avoid premature micro-optimizations that hurt readability without measured profiling evidence.

---

## 15. Documentation Consistency and Automated Quality Gates

- Keep package/plugin/app `README.md` files and `apps/docs/` accurate to the actual implementation—never document unimplemented APIs.
- Whenever a public `@zay/*` root export is added, changed, or removed, update `apps/docs/content/docs/concepts/stability-policy.mdx` and the package reference doc so `apps/docs/scripts/verify-docs.mjs` passes.
- Run the repository CI gates before completing a change:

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
