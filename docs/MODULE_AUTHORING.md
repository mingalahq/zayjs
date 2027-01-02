# Module Authoring Guide

Build private project modules or shareable public modules using `@zay/module-sdk`.

## Module Modes

- **Private module** (`src/modules/<slug>/`) — Lives inside your store project and auto-registers in `zay.config.ts`.
- **Public module** (`modules/<slug>/` or separate repo) — Shareable package with `package.json` exports and `tsup` build.

Both use the exact same `defineModule` contract and never edit `packages/core` or `apps/*`.

## Quick Scaffolding

```bash
# Scaffold and register a module
zay module create wishlist --private
zay module create @mgl/zay-module-wishlist --public

# Inspect and validate module contracts
zay module inspect wishlist
zay module validate
```

Add components to an existing module:

```bash
zay generate service wishlist
zay generate workflow create-order
zay generate subscriber order-created
zay generate api wishlist
zay generate admin-page loyalty
```

## Module Contract

Modules import only `@zay/module-sdk`, `@zay/types`, and `@zay/utils`:

```typescript
import { Hono } from "hono";
import { defineModule, requireModulePermission, respond } from "@zay/module-sdk";

export default defineModule<Hono>({
  manifest: {
    name: "loyalty",
    version: "0.1.0",
    distribution: "private",
    compatibility: { core: ">=0.1.0 <1.0.0", sdk: "^0.1.0" },
  },
  permissions: [
    { key: "loyalty:read", description: "Read loyalty records", module: "loyalty" },
    { key: "loyalty:write", description: "Write loyalty records", module: "loyalty" },
  ],
  register(ctx) {
    const admin = new Hono();
    admin.get("/", requireModulePermission(ctx.rbac, "loyalty:read"), (c) =>
      respond.ok(c, { items: [] }),
    );
    ctx.mountAdminRouter("loyalty", admin);
  },
});
```

## Supported Capabilities

- **Database** — SQL or Drizzle migrations inside the module `migrations/` folder (run explicitly via `zay db migrate` / `applyModuleMigrations`).
- **Services** — Pure TypeScript classes registered on the module container.
- **API Routes** — Admin and Store Hono routes returning `respond.ok`, `respond.created`, or `respond.error`.
- **Workflows & Events** — Multi-step Saga workflows (`ctx.workflows`) and async subscribers (`ctx.events`).
- **Admin UI** — Build custom Admin pages directly inside `apps/admin/src/features/` calling your `/admin/<module>/*` endpoints.

## Security & Guardrails

- **Scoped facades**: `register(ctx)` receives scoped RBAC, provider, event bus, cron, and public-config facades — never raw kernel internals.
- **Fail-closed admin routes**: Extension `/admin/*` routes require an authenticated admin session (`401` by default) and explicit `requireModulePermission(ctx.rbac, "...")` checks.
- **Database scope**: Module `tablePrefix` must match `^mod_`; runtime SQL guards block CTEs, schema escapes, and dynamic SQL outside the module's prefix.
- **Protected core boundaries**: Modules cannot overwrite core/kernel routes, modify immutable system RBAC roles, or resolve paths outside the workspace (remote packages must be valid npm specifiers).

## Project Registration

Register modules in `zay.config.ts`:

```typescript
export default {
  modules: [{ resolve: "./src/modules/loyalty" }],
};
```
