# Contributing to ZayJS

Thank you for your interest in contributing to **ZayJS** (`mingalahq/zayjs`). This guide explains how to set up your environment, follow repository standards, and submit pull requests.

By participating in this project, you agree to abide by our [Code of Conduct](./CODE_OF_CONDUCT.md).

## Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 8.0.0` (workspace uses `pnpm@8.15.9`)
- **PostgreSQL** `15+` (required for database migrations and integration tests)
- **Redis** (optional — only needed when testing `@zay/queue-bullmq`)

## Getting Started

1. Fork and clone the repository:

```bash
git clone https://github.com/mingalahq/zayjs.git
cd zayjs
```

2. Install dependencies:

```bash
pnpm install
```

3. Build all workspace packages:

```bash
pnpm build
```

4. Configure your local `.env` (for PostgreSQL-backed development and tests), then run migrations and seed data:

```bash
pnpm db:migrate
pnpm db:seed
```

5. Start the apps you are working on:

```bash
pnpm dev:server      # @zay/server (port 9000)
pnpm dev:admin       # @zay/admin (port 5173)
pnpm dev:storefront  # @zay/storefront (port 3000)
pnpm dev:docs        # @zay/docs (port 3001)
```

## Architecture & Coding Standards

Before making changes, review:

- [AGENTS.md](./AGENTS.md) — Engineering constitution and package ownership
- [docs/CODING_STANDARDS.md](./docs/CODING_STANDARDS.md) — Formatting, TypeScript, and architecture rules
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System design and domain isolation

Key rules enforced by CI:

- **Domain isolation:** Never import another domain's Drizzle tables or write cross-module SQL joins. Use `defineLink(...)` and `RemoteQueryEngine`.
- **Package boundaries:** Respect public exports (`@zay/core`, `@zay/db`) vs internal entry points (`@zay/core/internal`, `@zay/db/internal`). Use `#...` subpath imports inside packages rather than deep `../../` relative paths (`pnpm check:imports`).
- **Response envelopes:** Core routes and custom modules must use `respond.*` from `@zay/module-sdk`.
- **Control flow & style:** Always use `{}` braces for control-flow blocks (`style/useBlockStatements`), avoid nested ternaries (`style/noNestedTernary`), and separate logically distinct operations with a single blank line.
- **Database migrations:** Never modify released SQL files in `packages/db/drizzle/`. Always generate additive migrations with `pnpm db:generate`.
- **Environment & hosting neutrality:** Never access `process.env.*` directly in runtime `src/` (centralize in `@zay/config`), never hardcode `http://localhost:...` literals, and never couple code to a specific hosting provider.
- **Naming, tests & UI layering:** Use domain-prefixed kebab-case in `@zay/core` (`<module>-service.ts`, `<module>-routes.ts`, `<module>-schemas.ts`), keep all tests under `tests/` (never inside `src/`), use `@zay/ui` primitives for visual styling in apps (Tailwind for layout), and send app HTTP traffic through `@zay/js-sdk` (no raw `fetch()`).

## Reporting Bugs

Before opening a bug report, search existing issues to avoid duplicates. When filing an issue, include:

- A clear title and description of the problem
- Steps to reproduce (minimal code snippet or API request)
- Expected vs actual behavior
- Environment details (Node.js version, OS, PostgreSQL version, package version)

## Suggesting Features

Open a GitHub issue describing:

- The use case and problem being solved
- Whether it belongs in ZayCore, an official plugin (`ZayPlugin`), or a custom module (`ZayModule` via `@zay/module-sdk`)
- Any API, schema, or backwards-compatibility impact

## Pull Request Process

1. Create a focused branch from `main`:
   - `feat/<short-description>`
   - `fix/<short-description>`
   - `docs/<short-description>`
2. Keep pull requests small, cohesive, and scoped to a single concern.
3. Add or update unit, integration, or workflow tests covering both success and failure paths.
4. Update relevant documentation in `apps/docs/content/docs/` when behavior, routes, environment variables, or public exports change.
5. If you add or update dependencies, ensure `pnpm-lock.yaml` is synchronized (`pnpm install --frozen-lockfile` must pass).
6. Run the full verification suite before opening or updating a PR:

```bash
pnpm format:check
pnpm lint
pnpm check:imports
pnpm check:tests
pnpm typecheck
pnpm build
pnpm test:all
```

If you changed documentation, also run:

```bash
pnpm --filter @zay/docs typecheck
pnpm --filter @zay/docs build
```

## Public API & Stability Policy

- Public symbols must be exported from a package's root `src/index.ts` and documented in `apps/docs/content/docs/concepts/stability-policy.mdx` (verified by `apps/docs/scripts/verify-docs.mjs`).
- Avoid breaking changes to public APIs without prior discussion and deprecation notices.

## Security Issues

Please do not report security vulnerabilities in public GitHub issues. Report them privately via GitHub Security Advisories at [https://github.com/mingalahq/zayjs/security](https://github.com/mingalahq/zayjs/security).
