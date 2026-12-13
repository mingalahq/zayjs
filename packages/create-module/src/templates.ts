export interface ModuleTemplateOptions {
  packageName: string;
  slug: string;
  snake: string;
  pascalName: string;
  camelName: string;
  distribution: "private" | "public";
}

export function renderModuleFiles(
  opts: ModuleTemplateOptions,
): Record<string, string> {
  const { packageName, slug, snake, pascalName, camelName, distribution } = opts;
  const tablePrefix = `mod_${snake}_`;
  const tableName = `${tablePrefix}records`;

  const pkgJson = {
    name: packageName,
    version: "0.1.0",
    private: distribution === "private",
    type: "module",
    description: `${pascalName} custom business module for ZayJS`,
    main: "./dist/index.js",
    module: "./dist/index.js",
    types: "./dist/index.d.ts",
    exports: {
      ".": {
        types: "./dist/index.d.ts",
        import: "./dist/index.js",
        default: "./dist/index.js",
      },
      "./admin": {
        types: "./dist/admin.d.ts",
        import: "./dist/admin.js",
        default: "./dist/admin.js",
      },
    },
    files: ["dist"],
    scripts: {
      build: "tsup",
      typecheck: "tsc --noEmit",
      test: "vitest run",
    },
    dependencies: {
      "@zay/module-sdk": "^0.1.0",
      hono: "^4.6.20",
      zod: "^3.24.2",
    },
    peerDependencies: {
      "@zay/admin-sdk": "^0.1.0",
      "drizzle-orm": "^0.38.4",
      react: "^19.0.0",
    },
    devDependencies: {
      "@types/node": "^22.10.5",
      "@types/react": "^19.0.0",
      "@zay/admin-sdk": "^0.1.0",
      "drizzle-orm": "^0.38.4",
      react: "^19.0.0",
      tsup: "^8.3.5",
      typescript: "^5.7.3",
      vitest: "^3.0.5",
    },
  };

  return {
    "package.json": `${JSON.stringify(pkgJson, null, 2)}\n`,
    "tsconfig.json": `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "declaration": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
`,
    "tsup.config.ts": `import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/admin.tsx"],
  format: ["esm"],
  dts: true,
  clean: true,
  external: ["react", "react-dom", "@zay/admin-sdk"],
});
`,
    "src/schema.ts": `import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { ModuleMigrationEntry } from "@zay/module-sdk";

export const ${camelName}Records = pgTable("${tableName}", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ${camelName}Tables = {
  ${tableName}: ${camelName}Records,
};

export const ${camelName}Migrations: ModuleMigrationEntry[] = [
  {
    id: "0001_create_${snake}_records",
    description: "Create ${tableName} table owned by ${packageName}",
    upSql: \`
      CREATE TABLE IF NOT EXISTS ${tableName} (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    \`,
    downSql: \`DROP TABLE IF EXISTS ${tableName};\`,
  },
];
`,
    "src/service.ts": `import { randomUUID } from "node:crypto";
import type { ModuleDatabaseAccess } from "@zay/module-sdk";

export interface ${pascalName}Record {
  id: string;
  name: string;
  status: string;
  createdAt: string;
}

export class ${pascalName}Service {
  constructor(
    private readonly db: ModuleDatabaseAccess,
    private readonly defaultStatus: "active" | "archived" = "active",
  ) {}

  async list(): Promise<${pascalName}Record[]> {
    const res = await this.db.query<{
      id: string;
      name: string;
      status: string;
      created_at: Date | string;
    }>(
      \`SELECT id, name, status, created_at FROM ${tableName} ORDER BY created_at DESC\`,
    );
    return res.rows.map((row) => this.mapRecord(row));
  }

  async create(input: { name: string }): Promise<${pascalName}Record> {
    const id = \`${snake}_\${randomUUID()}\`;
    return this.db.transaction(async (tx) => {
      const res = await tx.query<{
        id: string;
        name: string;
        status: string;
        created_at: Date | string;
      }>(
        \`INSERT INTO ${tableName} (id, name, status) VALUES ($1, $2, $3) RETURNING id, name, status, created_at\`,
        [id, input.name.trim(), this.defaultStatus],
      );
      return this.mapRecord(res.rows[0]!);
    });
  }

  private mapRecord(row: {
    id: string;
    name: string;
    status: string;
    created_at: Date | string;
  }): ${pascalName}Record {
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at),
    };
  }
}
`,
    "src/routes.ts": `import { Hono } from "hono";
import { z } from "zod";
import {
  requireModulePermission,
  respond,
  type RbacPrincipal,
  type RbacServiceLike,
} from "@zay/module-sdk";
import type { ${pascalName}Service } from "./service.js";

export type ${pascalName}AdminEnv = {
  Variables: {
    principal?: RbacPrincipal | null;
    requestId?: string;
  };
};

const createRecordSchema = z.object({
  name: z.string().trim().min(1, "name is required"),
});

export function create${pascalName}StoreRouter(
  service: Pick<${pascalName}Service, "list">,
): Hono {
  const router = new Hono();
  router.get("/", async (c) => respond.list(c, await service.list()));
  return router;
}

export function create${pascalName}AdminRouter(
  service: Pick<${pascalName}Service, "list" | "create">,
  rbac: Pick<RbacServiceLike, "hasPermission">,
): Hono<${pascalName}AdminEnv> {
  const router = new Hono<${pascalName}AdminEnv>();

  router.get(
    "/",
    requireModulePermission(rbac, "${slug}:read"),
    async (c) => respond.list(c, await service.list()),
  );

  router.post(
    "/",
    requireModulePermission(rbac, "${slug}:write"),
    async (c) => {
      const body = await c.req.json().catch(() => null);
      const parsed = createRecordSchema.safeParse(body);
      if (!parsed.success) {
        return respond.error(c, parsed.error);
      }
      const created = await service.create(parsed.data);
      return respond.created(c, created);
    },
  );

  return router;
}
`,
    "src/admin.tsx": `"use client";

import { defineModuleAdminExtension } from "@zay/admin-sdk";

/**
 * Tip: Use \`useToast()\` from \`@zay/ui\` and \`getUserErrorMessage()\` from \`@zay/utils\`
 * for standardized notifications inside custom module actions:
 *   toast.success("${pascalName} saved successfully.");
 *   toast.error("Unable to save ${slug}.", { description: getUserErrorMessage(err) });
 */
function ${pascalName}OverviewWidget() {
  return (
    <div
      style={{
        padding: "0.75rem 1rem",
        borderRadius: "0.5rem",
        background: "var(--zay-bg-subtle, #f8fafc)",
        color: "var(--zay-fg, #0f172a)",
      }}
    >
      <strong>${pascalName}</strong> module active.
    </div>
  );
}

export const ${camelName}AdminExtension = defineModuleAdminExtension({
  moduleName: "${packageName}",
  widgets: [
    {
      id: "${slug}.dashboard-card",
      zone: "dashboard.after",
      order: 50,
      requiredPermission: "${slug}:read",
      component: ${pascalName}OverviewWidget,
    },
  ],
  routes: [
    {
      id: "${slug}.home",
      path: "/${slug}",
      label: "${pascalName}",
      requiredPermission: "${slug}:read",
      component: ${pascalName}OverviewWidget,
    },
  ],
});
`,
    "src/index.ts": `import type { Hono } from "hono";
import { z } from "zod";
import { defineModule, type ZayModule } from "@zay/module-sdk";
import { create${pascalName}AdminRouter, create${pascalName}StoreRouter } from "./routes.js";
import { ${camelName}Migrations, ${camelName}Tables } from "./schema.js";
import { ${pascalName}Service } from "./service.js";

export const ${camelName}ConfigSchema = z.object({
  defaultStatus: z.enum(["active", "archived"]).default("active"),
});

export type ${pascalName}Config = z.infer<typeof ${camelName}ConfigSchema>;

export function create${pascalName}Module(
  rawOptions: Partial<${pascalName}Config> = {},
): ZayModule<Hono, ${pascalName}Config> {
  const options = ${camelName}ConfigSchema.parse(rawOptions);

  return defineModule<Hono, ${pascalName}Config>({
    manifest: {
      name: "${packageName}",
      version: "0.1.0",
      description: "${pascalName} custom business module for ZayJS",
      distribution: "${distribution}",
      compatibility: {
        core: ">=0.1.0 <1.0.0",
        sdk: "^0.1.0",
      },
      capabilities: ["${slug}"],
      tablePrefix: "${tablePrefix}",
    },
    configSchema: ${camelName}ConfigSchema,
    database: {
      tablePrefix: "${tablePrefix}",
      tables: ${camelName}Tables,
      migrations: ${camelName}Migrations,
    },
    permissions: [
      { key: "${slug}:read", description: "Read ${slug} records", module: "${packageName}" },
      { key: "${slug}:write", description: "Write ${slug} records", module: "${packageName}" },
    ],
    admin: {
      navigation: [
        {
          id: "${slug}.nav",
          label: "${pascalName}",
          path: "/${slug}",
          requiredPermission: "${slug}:read",
        },
      ],
    },
    register(ctx) {
      const defaultStatus = ctx.config.defaultStatus ?? options.defaultStatus;
      const service = new ${pascalName}Service(ctx.db, defaultStatus);
      ctx.services.register("${slug}.service", service);
      ctx.mountStoreRouter("${slug}", create${pascalName}StoreRouter(service));
      ctx.mountAdminRouter("${slug}", create${pascalName}AdminRouter(service, ctx.rbac));
    },
  });
}

export default create${pascalName}Module;
export { ${pascalName}Service } from "./service.js";
export { ${camelName}Tables, ${camelName}Migrations } from "./schema.js";
`,
    [`tests/${slug}.test.ts`]: `import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { RbacPrincipal, RbacServiceLike } from "@zay/module-sdk";
import { create${pascalName}Module } from "../src/index.js";
import { create${pascalName}AdminRouter, type ${pascalName}AdminEnv } from "../src/routes.js";
import type { ${pascalName}Record } from "../src/service.js";

describe("${packageName}", () => {
  it("defines valid module manifest and database ownership", () => {
    const moduleDefinition = create${pascalName}Module();
    expect(moduleDefinition.manifest.name).toBe("${packageName}");
    expect(moduleDefinition.manifest.distribution).toBe("${distribution}");
    expect(moduleDefinition.database?.tablePrefix).toBe("${tablePrefix}");
    expect(moduleDefinition.database?.migrations).toHaveLength(1);
  });

  it("enforces RBAC permissions on Admin routes (401, 403, 200)", async () => {
    const app = new Hono<${pascalName}AdminEnv>();
    app.use("*", async (c, next) => {
      const role = c.req.header("x-role");
      c.set("principal", role ? { id: "u1", roles: [role] } : null);
      await next();
    });
    const fakeService = {
      list: async (): Promise<${pascalName}Record[]> => [],
      create: async (input: { name: string }): Promise<${pascalName}Record> => ({
        id: "rec_test",
        name: input.name,
        status: "active",
        createdAt: new Date().toISOString(),
      }),
    };
    const fakeRbac: Pick<RbacServiceLike, "hasPermission"> = {
      hasPermission: (principal: RbacPrincipal, _requiredPermission: string) =>
        Boolean(principal.roles?.includes("admin")),
    };
    app.route("/", create${pascalName}AdminRouter(fakeService, fakeRbac));

    expect((await app.request("/")).status).toBe(401);
    expect((await app.request("/", { headers: { "x-role": "viewer" } })).status).toBe(403);
    expect((await app.request("/", { headers: { "x-role": "admin" } })).status).toBe(200);
  });
});
`,
    "README.md": `# ${packageName}

${pascalName} custom business module for ZayJS (${distribution} distribution).

## Register in \`zay.config.ts\`

\`\`\`ts
import { defineConfig } from "@zay/types";

export default defineConfig({
  modules: [
    {
      resolve: "${distribution === "private" ? `./src/modules/${slug}` : packageName}",
      options: {
        defaultStatus: "active",
      },
    },
  ],
});
\`\`\`

## Development

\`\`\`bash
pnpm install
pnpm test
pnpm typecheck
pnpm build
\`\`\`

## Import Conventions

- Import ZayJS SDK APIs from workspace package exports (\`@zay/module-sdk\`, \`@zay/admin-sdk\`).
- Use short relative imports (\`./service.js\`, \`./schema.js\`) for sibling files inside \`src/\`.
- Use \`import type\` for type-only imports and avoid deep \`../../\` relative paths.
`,
  };
}
