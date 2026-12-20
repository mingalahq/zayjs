export interface AppTemplateContext {
  packageName: string;
  slug: string;
  displayName: string;
  currency: string;
  port: number;
  redis: boolean;
}

/** Generates all starter files for a standalone ZayJS store application. */
export function renderAppFiles(ctx: AppTemplateContext): Record<string, string> {
  const dependencies: Record<string, string> = {
    "@hono/node-server": "^1.13.7",
    "@zay/config": "^0.1.0",
    "@zay/core": "^0.1.0",
    "@zay/db": "^0.1.0",
    "@zay/types": "^0.1.0",
  };

  if (ctx.redis) {
    dependencies["@zay/queue-bullmq"] = "^0.1.0";
  }

  const pkgJson = {
    name: ctx.packageName,
    version: "0.1.0",
    private: true,
    type: "module",
    description: `${ctx.displayName} — powered by ZayJS headless commerce`,
    engines: {
      node: ">=22.0.0",
    },
    scripts: {
      dev: "tsx watch --env-file-if-exists=.env src/index.ts",
      build: "tsc",
      start: "node --env-file-if-exists=.env dist/index.js",
      typecheck: "tsc --noEmit",
      "db:migrate": "tsx --env-file-if-exists=.env src/scripts/migrate.ts",
      "db:seed": "tsx --env-file-if-exists=.env src/scripts/seed.ts",
    },
    dependencies,
    devDependencies: {
      "@types/node": "^22.10.5",
      tsx: "^4.19.2",
      typescript: "^5.7.3",
    },
  };

  const tsconfig = {
    compilerOptions: {
      target: "ES2022",
      module: "NodeNext",
      moduleResolution: "NodeNext",
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true,
      rootDir: "src",
      outDir: "dist",
      types: ["node"],
    },
    include: ["src", "zay.config.ts"],
    exclude: ["dist", "node_modules"],
  };

  const envLines = [
    "# PostgreSQL connection string",
    `DATABASE_URL=postgres://postgres:postgres@localhost:5432/${ctx.slug.replace(/-/g, "_")}`,
    "",
    "# Secret used for Better Auth sessions and signed guest order tokens (min 32 chars in production)",
    "AUTH_SECRET=replace-with-a-random-32-character-secret-in-production",
    "",
    "# HTTP server port & CORS allowlist",
    `PORT=${ctx.port}`,
    "CORS_ORIGINS=http://localhost:3000,http://localhost:5173",
  ];

  if (ctx.redis) {
    envLines.push(
      "",
      "# Redis URL for @zay/queue-bullmq (shared rate limits, cache, webhooks, cron)",
      "REDIS_URL=redis://localhost:6379",
      "WORKER_MODE=all",
    );
  }

  const zayConfig = ctx.redis
    ? `import { queueBullMQPlugin } from "@zay/queue-bullmq";
import type { ZayConfig } from "@zay/types";

const config: ZayConfig = {
  server: {
    port: Number(process.env.PORT ?? ${ctx.port}),
    corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3000,http://localhost:5173")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    rateLimit: {
      windowMs: 60_000,
      maxRequests: 120,
      authMax: 30,
      trustProxy: false,
    },
    logRequests: process.env.NODE_ENV === "production",
  },
  database: {
    url: process.env.DATABASE_URL,
  },
  plugins: [
    queueBullMQPlugin({
      redisUrl: process.env.REDIS_URL,
    }),
  ],
  modules: [
    // Register custom business modules scaffolded with \`npx create-zay-module\`:
    // import myModule from "./src/modules/my-module/index.js";
  ],
};

export default config;
`
    : `import type { ZayConfig } from "@zay/types";

const config: ZayConfig = {
  server: {
    port: Number(process.env.PORT ?? ${ctx.port}),
    corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3000,http://localhost:5173")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    rateLimit: {
      windowMs: 60_000,
      maxRequests: 120,
      authMax: 30,
      trustProxy: false,
    },
    logRequests: process.env.NODE_ENV === "production",
  },
  database: {
    url: process.env.DATABASE_URL,
  },
  plugins: [],
  modules: [
    // Register custom business modules scaffolded with \`npx create-zay-module\`:
    // import myModule from "./src/modules/my-module/index.js";
  ],
};

export default config;
`;

  const indexTs = `import { serve } from "@hono/node-server";
import { loadEnv } from "@zay/config";
import { createZayKernel } from "@zay/core";
import { createPgDbClient } from "@zay/db";
import config from "../zay.config.js";

async function main() {
  const env = loadEnv();
  const port = config.server?.port ?? env.port;
  const databaseUrl = config.database?.url ?? env.databaseUrl;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required. Copy .env.example to .env and configure PostgreSQL.");
  }

  const dbClient = createPgDbClient(databaseUrl);
  const kernel = await createZayKernel({
    config,
    dbClient,
  });

  await kernel.start();

  const server = serve({ fetch: kernel.app.fetch, port }, (info) => {
    console.log(\`[${ctx.slug}] ZayJS store API listening on http://localhost:\${info.port}\`);
  });

  const shutdown = async (signal: string) => {
    console.log(\`[${ctx.slug}] Received \${signal}, shutting down gracefully...\`);
    server.close();
    await kernel.shutdown();
    await dbClient.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  console.error("[${ctx.slug}] Failed to start ZayJS store:", error);
  process.exit(1);
});
`;

  const migrateTs = `import { loadEnv } from "@zay/config";
import { createPgDbClient, runZayMigrations } from "@zay/db";

async function main() {
  const env = loadEnv();

  if (!env.databaseUrl) {
    throw new Error("DATABASE_URL is required to run migrations.");
  }

  const dbClient = createPgDbClient(env.databaseUrl);

  try {
    await runZayMigrations(dbClient);
    console.log("[${ctx.slug}] Database migrations applied.");
  } finally {
    await dbClient.close();
  }
}

main().catch((error: unknown) => {
  console.error("[${ctx.slug}] Migration failed:", error);
  process.exit(1);
});
`;

  const seedTs = `import { loadEnv } from "@zay/config";
import { createZayKernel } from "@zay/core";
import { createPgDbClient } from "@zay/db";
import config from "../../zay.config.js";

async function main() {
  const env = loadEnv();
  const databaseUrl = config.database?.url ?? env.databaseUrl;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to seed the database.");
  }

  const dbClient = createPgDbClient(databaseUrl);
  const kernel = await createZayKernel({ config, dbClient });

  try {
    const existingRegions = await kernel.modules.region.list();

    if (existingRegions.length === 0) {
      await kernel.modules.region.create({
        name: "Default Region",
        currencyCode: "${ctx.currency}",
        countries: [
          {
            iso2: "${ctx.currency === "mmk" ? "mm" : "us"}",
            name: "${ctx.currency === "mmk" ? "Myanmar" : "United States"}",
          },
        ],
      });
    }

    const existingChannels = await kernel.modules.salesChannel.list();

    if (existingChannels.length === 0) {
      await kernel.modules.salesChannel.create({
        name: "Default Storefront",
        description: "Primary web storefront channel",
      });
    }

    console.log("[${ctx.slug}] Initial region and sales channel ready.");
  } finally {
    await kernel.shutdown();
    await dbClient.close();
  }
}

main().catch((error: unknown) => {
  console.error("[${ctx.slug}] Seed failed:", error);
  process.exit(1);
});
`;

  const gitignore = `node_modules/
dist/
.env
.env.local
*.log
.DS_Store
`;

  const readme = `# ${ctx.displayName}

Headless commerce store powered by **ZayJS**.

## Quick Start

\`\`\`bash
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
\`\`\`

Your ZayJS API will be running at \`http://localhost:${ctx.port}\`.

## Adding Custom Modules

\`\`\`bash
npx create-zay-module loyalty ./src/modules/loyalty
\`\`\`

Register the module inside \`zay.config.ts\` under \`modules\`.
`;

  return {
    "package.json": `${JSON.stringify(pkgJson, null, 2)}\n`,
    "tsconfig.json": `${JSON.stringify(tsconfig, null, 2)}\n`,
    ".env.example": `${envLines.join("\n")}\n`,
    ".gitignore": gitignore,
    "zay.config.ts": zayConfig,
    "README.md": readme,
    "src/index.ts": indexTs,
    "src/scripts/migrate.ts": migrateTs,
    "src/scripts/seed.ts": seedTs,
    "src/modules/.gitkeep": "",
  };
}
