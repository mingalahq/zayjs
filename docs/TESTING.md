# ZayJS Testing Guide

Commands, test suites, and isolation rules for verifying `zayjs-framework`.

## Verification Gates

Run these before opening a PR or cutting a release:

```bash
pnpm lint            # Biome lint (0 errors, 0 warnings)
pnpm check:imports   # Package & /internal boundary checks
pnpm check:tests     # Test suite structure checks
pnpm typecheck       # Full workspace TypeScript check
pnpm build           # Full 16-package workspace build
pnpm test:all        # Unit + integration + workflow suites
```

## Test Suites

- `pnpm test:unit` — Pure logic, SDK contracts, UI components, and route helpers (no database).
- `pnpm test:workflow` — Multi-step Saga workflows and compensation rollbacks.
- `pnpm test:integration` — Drizzle repositories, `RemoteQueryEngine`, and kernel HTTP routes against PostgreSQL.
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

- Point `DATABASE_URL` to a disposable local or CI PostgreSQL database, never production.
- Delete only test-created IDs during teardown.
- Import only public SDK entry points in module and plugin tests.
- Run `pnpm install --frozen-lockfile` after any `package.json` dependency change.
