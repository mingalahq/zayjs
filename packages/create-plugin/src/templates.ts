export interface PluginTemplateOptions {
  packageName: string;
  slug: string;
  camelName: string;
  pascalName?: string;
}

export function renderPluginFiles(opts: PluginTemplateOptions): Record<string, string> {
  const pascalName =
    opts.pascalName ?? opts.camelName.charAt(0).toUpperCase() + opts.camelName.slice(1);
  return {
    "AGENTS.md": `# ${opts.packageName} Plugin Guide

This plugin targets the **Zay** headless commerce framework using stable developer contracts (\`@zay/types\`, \`@zay/module-sdk\`, \`@zay/admin-sdk\`).

## Architectural Rules
- **Domain Isolation**: Never import internal Drizzle tables from another module; declare cross-module links with \`defineLink(...)\` and read via \`ctx.remoteQuery.graph(...)\`.
- **No Core/DB Internal Imports**: Never import from \`@zay/core\`, \`@zay/core/internal\`, or \`@zay/db/internal\`. Interact with the runtime through \`ZayPluginContext\` (\`ctx\`).
- **RBAC Required**: Every \`/admin/*\` route mounted by this plugin must declare a permission and guard it with \`requireModulePermission(ctx.rbac, "<resource>:<action>")\`.
- **Import Conventions**: Import framework contracts from package exports (\`@zay/types\`, \`@zay/module-sdk\`, \`@zay/admin-sdk\`), use \`import type\` for type-only imports, and avoid deep \`../../\` relative paths.
- **Clean-Room TypeScript**: Keep all code original, typed, and self-contained so merchants can install it via \`zay.config.ts\`.

## Verification
\`\`\`bash
pnpm build
pnpm typecheck
\`\`\`
`,
    "package.json": `${JSON.stringify(
      {
        name: opts.packageName,
        version: "0.1.0",
        type: "module",
        main: "./dist/index.js",
        types: "./dist/index.d.ts",
        exports: {
          ".": {
            types: "./dist/index.d.ts",
            import: "./dist/index.js",
          },
          "./admin": {
            types: "./dist/admin.d.ts",
            import: "./dist/admin.js",
          },
        },
        files: ["dist"],
        scripts: {
          build: "tsup",
          typecheck: "tsc --noEmit",
          test: "vitest run",
        },
        peerDependencies: {
          "@zay/admin-sdk": "^0.1.0",
          "@zay/module-sdk": "^0.1.0",
          "@zay/types": "^0.1.0",
          hono: "^4.6.0",
          react: ">=19.0.0",
        },
        devDependencies: {
          "@types/node": "^22.10.5",
          "@types/react": "^19.0.0",
          "@types/react-dom": "^19.0.0",
          "@zay/admin-sdk": "^0.1.0",
          "@zay/module-sdk": "^0.1.0",
          "@zay/types": "^0.1.0",
          hono: "^4.6.20",
          react: "^19.0.0",
          "react-dom": "^19.0.0",
          tsup: "^8.3.5",
          typescript: "^5.7.3",
          vitest: "^3.0.5",
        },
      },
      null,
      2,
    )}\n`,
    "tsconfig.json": `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          lib: ["ES2022", "DOM", "DOM.Iterable"],
          module: "ESNext",
          moduleResolution: "bundler",
          jsx: "react-jsx",
          strict: true,
          declaration: true,
          skipLibCheck: true,
        },
        include: ["src"],
      },
      null,
      2,
    )}\n`,
    "tsup.config.ts": `import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/admin.tsx"],
  format: ["esm"],
  dts: true,
  clean: true,
  external: ["@zay/module-sdk", "@zay/types", "@zay/admin-sdk", "hono", "react"],
});
`,
    "src/index.ts": `import { Hono } from "hono";
import { requireModulePermission, respond, type RbacPrincipal } from "@zay/module-sdk";
import { definePlugin } from "@zay/types";

type PluginHonoEnv = {
  Variables: {
    principal: RbacPrincipal | null;
    requestId?: string;
  };
};

export interface ${pascalName}Options {
  enabled?: boolean;
}

export function ${opts.camelName}Plugin(options: ${pascalName}Options = {}) {
  let unsubscribeOrderPlaced: (() => void) | null = null;

  return definePlugin<Hono<PluginHonoEnv>>({
    name: "${opts.packageName}",
    version: "0.1.0",
    description: "Custom Zay commerce plugin",
    compatibility: { core: ">=0.1.0 <1.0.0" },
    capabilities: ["${opts.slug}"],
    permissions: [
      {
        key: "${opts.slug}:read",
        description: "Read ${opts.slug} data in Admin",
        module: "${opts.slug}",
      },
    ],
    setup(ctx) {
      if (options.enabled === false) return;

      // Expose safe, non-secret settings to storefronts via GET /store/store.
      ctx.registerPublicConfig("${opts.slug}", { enabled: options.enabled ?? true });

      const storeRouter = new Hono<PluginHonoEnv>();
      storeRouter.get("/ping", (c) => respond.ok(c, { plugin: "${opts.packageName}", ok: true }));
      ctx.mountStoreRouter("/${opts.slug}", storeRouter);

      const adminRouter = new Hono<PluginHonoEnv>();
      adminRouter.get(
        "/status",
        requireModulePermission(ctx.rbac, "${opts.slug}:read"),
        (c) => respond.ok(c, { plugin: "${opts.packageName}", status: "active" }),
      );
      ctx.mountAdminRouter("/${opts.slug}", adminRouter);

      unsubscribeOrderPlaced = ctx.events.subscribe("order.placed", (payload) => {
        console.info("[${opts.packageName}] order.placed:", payload.orderId);
      });
    },
    teardown() {
      unsubscribeOrderPlaced?.();
      unsubscribeOrderPlaced = null;
    },
  });
}

export default ${opts.camelName}Plugin;
`,
    "src/admin.tsx": `"use client";

import { defineAdminExtension } from "@zay/admin-sdk";
import type { AdminWidgetProps } from "@zay/types";

function SampleOrderWidget({ context }: AdminWidgetProps) {
  return (
    <div
      style={{
        padding: "1rem",
        borderRadius: "0.75rem",
        background: "var(--zay-bg-subtle, #f8fafc)",
        color: "var(--zay-fg, #0f172a)",
      }}
    >
      <strong>${opts.packageName}</strong>
      <p
        style={{
          margin: "0.25rem 0 0",
          fontSize: "0.875rem",
          color: "var(--zay-fg-muted, #475569)",
        }}
      >
        Order context: {String(context?.orderId ?? "preview")}
      </p>
    </div>
  );
}

export const adminExtension = defineAdminExtension({
  pluginName: "${opts.packageName}",
  widgets: [
    {
      id: "${opts.slug}-order-widget",
      zone: "order.details.after",
      order: 50,
      requiredPermission: "${opts.slug}:read",
      component: SampleOrderWidget,
    },
  ],
});
`,
    [`tests/${opts.slug}.test.ts`]: `import { describe, expect, it } from "vitest";
import ${opts.camelName}Plugin from "../src/index.js";

describe("${opts.packageName}", () => {
  it("defines valid plugin metadata and permissions", () => {
    const plugin = ${opts.camelName}Plugin();
    expect(plugin.name).toBe("${opts.packageName}");
    expect(plugin.compatibility?.core).toBe(">=0.1.0 <1.0.0");
    expect(plugin.permissions?.map((p) => p.key)).toContain("${opts.slug}:read");
  });
});
`,
  };
}
