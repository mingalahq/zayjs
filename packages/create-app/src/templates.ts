import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderTemplateString, toRegionCountryInput } from "@zay/utils";

export interface AppTemplateContext {
  packageName: string;
  slug: string;
  displayName: string;
  currency: string;
  country: string;
  port: number;
  redis: boolean;
}

function resolveFrameworkVersionRange(): string {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require("../package.json") as { version?: string };

    if (typeof pkg.version === "string" && pkg.version.trim().length > 0) {
      return `^${pkg.version.trim()}`;
    }
  } catch {
    // Fallback when package.json cannot be resolved in unusual bundled environments
  }

  return "^0.1.0";
}

function resolveTemplatesRoot(): string {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(currentDir, "../templates"), resolve(currentDir, "../../templates")];

  for (const dir of candidates) {
    if (existsSync(dir)) {
      return dir;
    }
  }

  throw new Error(
    `[create-zay-app] Templates directory not found (checked: ${candidates.join(", ")}).`,
  );
}

function loadTemplate(relPath: string, vars: Record<string, string>): string {
  const raw = readFileSync(join(resolveTemplatesRoot(), relPath), "utf8");

  return renderTemplateString(raw, vars);
}

export const FRAMEWORK_VERSION_RANGE: string = resolveFrameworkVersionRange();

/** Generates all starter files for a standalone ZayJS store application. */
export function renderAppFiles(ctx: AppTemplateContext): Record<string, string> {
  const regionCountry = toRegionCountryInput(ctx.country);
  const dependencies: Record<string, string> = {
    "@hono/node-server": "^1.13.7",
    "@zay/config": FRAMEWORK_VERSION_RANGE,
    "@zay/core": FRAMEWORK_VERSION_RANGE,
    "@zay/db": FRAMEWORK_VERSION_RANGE,
    "@zay/types": FRAMEWORK_VERSION_RANGE,
    "@zay/utils": FRAMEWORK_VERSION_RANGE,
  };

  if (ctx.redis) {
    dependencies["@zay/queue-bullmq"] = FRAMEWORK_VERSION_RANGE;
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
      start: "node --env-file-if-exists=.env dist/src/index.js",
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

  const vars: Record<string, string> = {
    slug: ctx.slug,
    displayName: ctx.displayName,
    port: String(ctx.port),
    currency: ctx.currency,
    currencyUpper: ctx.currency.toUpperCase(),
    countryIso2: regionCountry.iso2,
    countryIso2Upper: regionCountry.iso2.toUpperCase(),
    countryName: regionCountry.name,
    pluginImports: ctx.redis ? 'import { queueBullMQPlugin } from "@zay/queue-bullmq";\n' : "",
    pluginsBlock: ctx.redis
      ? "[\n    ...(env.redisUrl ? [queueBullMQPlugin({ redisUrl: env.redisUrl })] : []),\n  ]"
      : "[]",
  };

  return {
    "package.json": `${JSON.stringify(pkgJson, null, 2)}\n`,
    "tsconfig.json": loadTemplate("tsconfig.json.tmpl", vars),
    ".env.example": `${envLines.join("\n")}\n`,
    ".gitignore": loadTemplate(".gitignore.tmpl", vars),
    "zay.config.ts": loadTemplate("zay.config.ts.tmpl", vars),
    "README.md": loadTemplate("README.md.tmpl", vars),
    "src/index.ts": loadTemplate("src/index.ts.tmpl", vars),
    "src/scripts/migrate.ts": loadTemplate("src/scripts/migrate.ts.tmpl", vars),
    "src/scripts/seed.ts": loadTemplate("src/scripts/seed.ts.tmpl", vars),
    "src/modules/.gitkeep": "",
  };
}
