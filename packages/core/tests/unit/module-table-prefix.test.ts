import type { ZayDbClient } from "@zay/db";
import { defineModule, extractRequestId } from "@zay/module-sdk";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { ZayLogger } from "#kernel/logger";
import { applyModuleMigrations, ModuleLoader } from "#kernel/module-loader";
import { ModuleRegistry } from "#kernel/module-registry";
import type { ZayHonoEnv } from "#rbac/middleware";

type LoaderDeps = ConstructorParameters<typeof ModuleLoader>[0];

function createLoader(logger?: ZayLogger): ModuleLoader {
  const deps: Partial<LoaderDeps> = {
    logger,
    storeApp: new Hono<ZayHonoEnv>(),
    adminApp: new Hono<ZayHonoEnv>(),
    coreServices: {},
    mergedTables: {},
    publicPluginConfig: {},
    adminExtensions: [],
    moduleRegistry: new ModuleRegistry(),
  };

  return new ModuleLoader(deps as LoaderDeps);
}

function createRecordingDbClient() {
  const query = vi.fn(async (sql: string) => ({
    rows: sql.includes("pg_try_advisory_lock") ? [{ acquired: true }] : [],
  }));
  const dbClient = { pool: { query } } as unknown as ZayDbClient<Record<string, unknown>>;

  return { dbClient, query };
}

const collidingModules = ["@acme/foo-bar", "@acme-foo/bar"] as const;

describe("module table prefixes", () => {
  it("rejects colliding modules at load time and explains how to fix it", async () => {
    const modules = collidingModules.map((name) =>
      defineModule<Hono<ZayHonoEnv>>({ manifest: { name, version: "1.0.0" } }),
    );

    await expect(createLoader().loadAll(modules)).rejects.toThrow(
      /"@acme-foo\/bar" tablePrefix "mod_acme_foo_bar_" collides with module "@acme\/foo-bar"\. Set a unique manifest\.tablePrefix/,
    );
  });

  it("loads colliding names once one sets its own prefix", async () => {
    const summaries = await createLoader().loadAll([
      { manifest: { name: collidingModules[0], version: "1.0.0" } },
      {
        manifest: { name: collidingModules[1], version: "1.0.0" },
        database: { tablePrefix: "mod_acmefoo_bar_" },
      },
    ]);

    expect(summaries.map((summary) => summary.migrationPlan.tablePrefix)).toEqual([
      "mod_acme_foo_bar_",
      "mod_acmefoo_bar_",
    ]);
  });

  it("loads a module whose name starts with a digit", async () => {
    const [summary] = await createLoader().loadAll([
      { manifest: { name: "2fa", version: "1.0.0" } },
    ]);

    expect(summary?.migrationPlan.tablePrefix).toBe("mod_m2fa_");
  });

  it("rejects colliding modules before the migration runner sends any SQL", async () => {
    const { dbClient, query } = createRecordingDbClient();
    const modules = collidingModules.map((moduleName) => ({
      moduleName,
      migrations: [
        { id: "0001_init", upSql: "CREATE TABLE IF NOT EXISTS mod_acme_foo_bar_items (id TEXT)" },
      ],
    }));

    await expect(applyModuleMigrations(dbClient, modules)).rejects.toThrow(/collides with module/);
    await expect(applyModuleMigrations(dbClient, modules, { dryRun: true })).rejects.toThrow(
      /collides with module/,
    );
    expect(query).not.toHaveBeenCalled();
  });

  it("still accepts one module split across several migration entries", async () => {
    const { dbClient } = createRecordingDbClient();
    const result = await applyModuleMigrations(dbClient, [
      {
        moduleName: "loyalty",
        migrations: [{ id: "0001", upSql: "CREATE TABLE mod_loyalty_accounts (id TEXT)" }],
      },
      {
        moduleName: "loyalty",
        migrations: [{ id: "0002", upSql: "CREATE TABLE mod_loyalty_rewards (id TEXT)" }],
      },
    ]);

    expect(result.applied.map((record) => record.migrationId)).toEqual(["0001", "0002"]);
  });
});

describe("overlapping module table prefixes", () => {
  async function loadModules(names: string[]) {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const summaries = await createLoader(logger).loadAll(
      names.map((name) => ({ manifest: { name, version: "1.0.0" } })),
    );
    const warnings = logger.warn.mock.calls.map(([message]) => String(message));

    return { loadedNames: summaries.map((summary) => summary.name), warnings };
  }

  it.each([[["acme", "acme-foo"]], [["acme-foo", "acme"]]])(
    "loads %j and warns once, naming the module with wider access",
    async (names) => {
      const { loadedNames, warnings } = await loadModules(names);

      expect([...loadedNames].sort()).toEqual(["acme", "acme-foo"]);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain(
        'Module "acme" tablePrefix "mod_acme_" overlaps "mod_acme_foo_" owned by module "acme-foo", so "acme" can read and write its tables.',
      );
    },
  );

  it("warns once for each overlapping pair", async () => {
    const { warnings } = await loadModules(["acme", "acme-foo", "acme-foo-bar"]);

    expect(warnings).toHaveLength(3);
  });

  it("does not warn when prefixes only look similar", async () => {
    const { warnings } = await loadModules(["acme", "acmefoo", "loyalty"]);

    expect(warnings).toEqual([]);
  });
});

describe("extractRequestId on a Hono context", () => {
  it("returns undefined before middleware sets an ID, and the ID afterwards", async () => {
    const app = new Hono<ZayHonoEnv>();
    app.get("/", (c) => {
      const before = extractRequestId(c);
      c.set("requestId", "req_1");

      return c.json({ before: before ?? null, after: extractRequestId(c) });
    });

    expect(await (await app.request("/")).json()).toEqual({ before: null, after: "req_1" });
  });
});
