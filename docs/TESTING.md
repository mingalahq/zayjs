# ZayJS Testing Guide

Commands, test suites, and isolation rules for verifying `zayjs-framework`.

## Verification Gates

Run these before opening a PR or cutting a release:

```bash
pnpm format:check    # Biome formatting check
pnpm lint            # Biome lint (0 errors, 0 warnings)
pnpm check:imports   # Package & /internal boundary checks
pnpm check:tests     # Test suite structure checks
pnpm typecheck       # Full workspace TypeScript check
pnpm build           # Full 17-package workspace build
pnpm test:all        # Unit + integration + workflow suites
```

## Test Suites

- `pnpm test:unit` — Pure logic, SDK contracts, jsdom UI components (`*.test.tsx`), and route helpers (no database).
- `pnpm test:workflow` — Multi-step Saga workflows and compensation rollbacks (`*.workflow.test.ts`).
- `pnpm test:integration` — Drizzle repositories, `RemoteQueryEngine`, and kernel HTTP routes against PGlite or PostgreSQL (`*.integration.test.ts`, plus `postgres-modules.integration.test.ts` and `inventory-reliability.integration.test.ts` on real PostgreSQL in CI).
- `pnpm test:all` — Runs all three suites sequentially.

## Kernel Test Handle

Integration tests use `createTestZayKernel()` from `packages/core/tests/helpers/test-db.ts`, returning a `ZayKernelTestHandle` (which extends `ZayKernel` and exposes `internals` for test assertions without widening the public `ZayKernel` type):

```typescript
const kernel = await createTestZayKernel();
try {
  // Exercise routes via kernel.app.request(...) or services via kernel.internals
} finally {
  await kernel.shutdown();
}
```

## Isolation Rules

- Place all tests under `tests/` (`tests/unit/`, `tests/*.integration.test.ts`, `tests/workflows/`) — never colocate `*.test.ts` inside `src/`.
- Never hardcode `http://localhost:...` literals in tests; use `@zay/config` helpers or `https://*.zay.test` in isolated unit tests.
- Point `DATABASE_URL` to a disposable local or CI PostgreSQL database, never production.
- Delete only test-created IDs during teardown.
- Import only public SDK entry points in module and plugin tests.
- Run `pnpm install --frozen-lockfile` after any `package.json` dependency change.
