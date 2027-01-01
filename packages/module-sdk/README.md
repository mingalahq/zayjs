# `@zay/module-sdk`

Official SDK for building **private** and **public** custom business modules on the ZayJS commerce framework.

## Ownership Model

- **ZayCore** owns `@zay/core`, core commerce modules, and official infrastructure plugins (`@zay/queue-bullmq`).
- **ZayJS Developers** build custom business capabilities (e.g. Member Voucher, Wishlist, Booking, Subscription, Rental) using `defineModule()` from `@zay/module-sdk`.

Private and public modules share the exact same runtime contract and lifecycle.

## Public API

- **Module Definition**: `defineModule`, `validateModuleManifest`, `validateModuleConfig`, `ModuleConfigValidationError`, `deriveModuleTablePrefix`.
- **HTTP Envelopes**: `respond` (`respond.ok`, `respond.created`, `respond.accepted`, `respond.list`, `respond.noContent`, `respond.error`), `buildPaginationMetadata`, `normalizeErrorResponse`, `extractRequestId`.
- **RBAC Guard**: `requireModulePermission(rbac, permission)` enforcing `401`/`403` using standardized `respond.error` envelopes.
- **Contracts**: Re-exports shared DTOs, error codes (`ZAY_ERROR_CODES`), and module interfaces from `@zay/types`.

## Trust & Database Ownership Model

- **Trusted Server-Side Code**: Both private and public custom modules are loaded dynamically into the host Node.js process and execute with full process privileges (there is no JS VM sandbox). Only install audited, trusted module packages.
- **Defense-in-Depth DB Guardrail**: `ctx.db.query()`, `ctx.db.transaction()`, and `ctx.db.table(name)` enforce `tablePrefix` (`mod_<slug>_`) and `ownedTables` boundaries at runtime (with optional `manifest.readAccess`), preventing accidental cross-domain coupling—not isolating untrusted JavaScript.
- **Multi-Tenant Untrusted Extensions**: For untrusted third-party or multi-tenant extensions, run them out-of-process (separate container/service over HTTP + webhooks + API keys) rather than via `ModuleLoader`.
- For production deployments on plain Node `>=22`, compile modules to `dist/index.js` (`pnpm build`).

## Quick Example

```ts
import { Hono } from "hono";
import { z } from "zod";
import { defineModule, respond } from "@zay/module-sdk";

export default defineModule({
  manifest: {
    name: "member-voucher",
    version: "0.1.0",
    description: "Table reservations and menu management",
    distribution: "private",
    compatibility: { core: "^0.1.0", sdk: "^0.1.0" },
  },
  configSchema: z.object({
    defaultTurnMinutes: z.number().int().positive().default(90),
  }),
  register(ctx) {
    const router = new Hono();
    router.get("/health", (c) =>
      respond.ok(c, { ok: true, turnMinutes: ctx.config.defaultTurnMinutes }),
    );
    ctx.mountStoreRouter("member-voucher", router);
  },
});
```

## Development

```bash
pnpm --filter @zay/module-sdk build
pnpm --filter @zay/module-sdk typecheck
pnpm --filter @zay/module-sdk test
```
