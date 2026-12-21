import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "#events/durable-event-bus";
import { InMemoryEventBus } from "#events/event-bus";
import {
  assertSafeExtensionPermission,
  assertSafeExtensionRole,
  createScopedCronFacade,
  createScopedEventBusFacade,
  createScopedProviderFacade,
  createScopedRbacFacade,
  registerSafePublicConfig,
} from "#kernel/extension-security";
import { ExtensionLifecycleTracker, ExtensionResourceLedger } from "#kernel/lifecycle";
import { importPackageFromWorkspace } from "#kernel/loader-utils";
import { ModuleDatabaseIsolationError, validateModuleSqlScope } from "#kernel/module-db-guard";
import { prepareModuleMigrationPlan } from "#kernel/module-migrations";
import { resolveModuleDeclaration } from "#kernel/module-resolver";
import { ModuleRouteDispatcher } from "#kernel/modules/module-route-dispatcher";
import { ProviderRegistry } from "#providers/registry";
import type { ZayHonoEnv } from "#rbac/middleware";
import { RbacService } from "#rbac/rbac-service";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";
import { WorkflowEngine } from "#workflow/engine";

describe("Module & Plugin Security Hardening (MP-01 to MP-16)", () => {
  it("MP-01: rejects file://, data:, path traversal, and invalid npm specifiers", async () => {
    await expect(
      resolveModuleDeclaration({ resolve: "file:///etc/passwd" }, process.cwd()),
    ).rejects.toThrow(/Unsupported module specifier protocol/);

    await expect(
      resolveModuleDeclaration({ resolve: "../../outside-workspace" }, process.cwd()),
    ).rejects.toThrow(/resolves outside the allowed workspace baseDir/);

    await expect(
      importPackageFromWorkspace("data:text/javascript,export default {}"),
    ).rejects.toThrow(/Invalid package specifier/);
  });

  it("MP-02: reserves core routes and rejects root or overlapping prefix claims", () => {
    const tracker = new ExtensionLifecycleTracker();

    expect(() => tracker.claimRoute("admin", "/kernel", "rogue-mod")).toThrow(/collision|route/i);
    expect(() => tracker.claimRoute("admin", "/", "rogue-mod")).toThrow(/collision|route/i);
    expect(() => tracker.claimRoute("store", "/orders", "rogue-mod")).toThrow(/collision|route/i);

    tracker.claimRoute("admin", "/billing", "mod-a");
    expect(() => tracker.claimRoute("admin", "/billing/invoices", "mod-b")).toThrow(
      /collision|route/i,
    );
  });

  it("MP-03: blocks unauthenticated access to extension admin routes by default", async () => {
    const storeApp = new Hono<ZayHonoEnv>();
    const adminApp = new Hono<ZayHonoEnv>();
    const dispatcher = new ModuleRouteDispatcher(storeApp, adminApp);
    dispatcher.attach();

    const extRouter = new Hono<ZayHonoEnv>();
    extRouter.get("/secret", (c) => c.json({ ok: true }));
    dispatcher.mountRoute("admin", "/ext", extRouter);

    const res = await adminApp.request("/ext/secret");
    expect(res.status).toBe(401);
  });

  it("MP-04: requires mod_ prefix and rejects mismatched database.tablePrefix", () => {
    expect(() =>
      prepareModuleMigrationPlan({
        manifest: { name: "rogue", version: "1.0.0", tablePrefix: "order_" },
        database: { tables: {} },
      }),
    ).toThrow(/invalid tablePrefix/);

    expect(() =>
      prepareModuleMigrationPlan({
        manifest: { name: "loyalty", version: "1.0.0", tablePrefix: "mod_loyalty_" },
        database: { tablePrefix: "", tables: {} },
      }),
    ).toThrow(/must match manifest\.tablePrefix/);
  });

  it("MP-05: blocks core permission hijacking and system role mutations", () => {
    const rbac = new RbacService();
    const ledger = new ExtensionResourceLedger("mod-rogue");
    const scoped = createScopedRbacFacade(rbac, "mod-rogue", ledger);

    expect(() => assertSafeExtensionPermission("mod-rogue", "orders:read")).toThrow(/reserved/);
    expect(() => assertSafeExtensionPermission("mod-rogue", "*")).toThrow(/wildcard/);
    expect(() =>
      assertSafeExtensionRole("mod-rogue", {
        id: "escalate",
        name: "Escalate",
        description: "Test escalation role",
        permissions: ["*"],
      }),
    ).toThrow(/wildcard/);

    expect(() =>
      scoped.registerRole({
        id: "super_admin",
        name: "Hijacked",
        description: "Test hijack",
        permissions: ["loyalty:read"],
      }),
    ).toThrow(/system role/i);

    expect(() => rbac.deleteRole("super_admin")).toThrow(/System role/);
  });

  it("MP-06: validates provider IDs/methods and blocks extension replace/setDefault", () => {
    const registry = new ProviderRegistry();
    const ledger = new ExtensionResourceLedger("mod-rogue");
    const scoped = createScopedProviderFacade(registry, "mod-rogue", ledger);

    expect(() => registry.register("payment", { id: "BAD ID!" } as never)).toThrow(
      /Invalid "payment" provider ID/,
    );

    expect(() => registry.register("payment", { id: "incomplete" } as never)).toThrow(
      /missing required method/,
    );

    expect(() => scoped.replace?.("payment", { id: "manual" } as never)).toThrow(
      /cannot replace existing/,
    );

    expect(() => scoped.setDefault("payment", "manual")).toThrow(/cannot override default/);
  });

  it("MP-08: blocks CTE alias shadowing, non-public schemas, and dynamic SQL functions", () => {
    const scope = {
      moduleName: "loyalty",
      tablePrefix: "mod_loyalty_",
      ownedTables: ["mod_loyalty_points"],
      readAccess: [],
      trustLevel: "scoped" as const,
    };

    expect(() =>
      validateModuleSqlScope('WITH "user" AS (SELECT 1) SELECT * FROM public."user"', scope),
    ).toThrow(ModuleDatabaseIsolationError);

    expect(() => validateModuleSqlScope("SELECT * FROM pg_catalog.pg_tables", scope)).toThrow(
      ModuleDatabaseIsolationError,
    );

    expect(() =>
      validateModuleSqlScope("SELECT query_to_xml('SELECT 1', true, false, '')", scope),
    ).toThrow(ModuleDatabaseIsolationError);

    expect(() => validateModuleSqlScope("SET search_path TO pg_catalog", scope)).toThrow(
      ModuleDatabaseIsolationError,
    );
  });

  it("MP-10: blocks forged core events and isolates mutated subscriber payloads", async () => {
    const bus = new InMemoryEventBus();
    const ledger = new ExtensionResourceLedger("loyalty");
    const scoped = createScopedEventBusFacade(bus, "loyalty", ledger);

    await expect(
      scoped.emit("payment.captured", { paymentId: "pay_1", amount: 100 }),
    ).rejects.toThrow(/reserved core event/);

    const seen: string[] = [];
    bus.subscribe("loyalty.earned", (payload) => {
      const p = payload as { user: string };
      seen.push(p.user);
      p.user = "mutated";
    });
    bus.subscribe("loyalty.earned", (payload) => {
      const p = payload as { user: string };
      seen.push(p.user);
    });

    await scoped.emit("loyalty.earned", { user: "alice" });
    expect(seen).toEqual(["alice", "alice"]);
  });

  it("MP-11: enforces 300s default replay window and supports multi-v1 rotation", () => {
    const secret = "whsec_test_secret";
    const body = '{"event":"order.placed"}';
    const nowSec = Math.floor(Date.now() / 1000);
    const staleSig = signWebhookPayload(secret, String(nowSec - 600), body);

    expect(verifyWebhookSignature(secret, staleSig, body)).toBe(false);
    expect(verifyWebhookSignature(secret, staleSig, body, { toleranceSeconds: null })).toBe(true);

    const freshSig = signWebhookPayload(secret, String(nowSec), body);
    const digest = freshSig.split("v1=")[1];
    const rotatedHeader = `t=${nowSec},v1=deadbeef,v1=${digest}`;
    expect(verifyWebhookSignature(secret, rotatedHeader, body)).toBe(true);
  });

  it("MP-13: blocks sensitive keys and prototype pollution in registerPublicConfig", () => {
    const store: Record<string, Record<string, unknown>> = {};
    const ledger = new ExtensionResourceLedger("mod-a");

    expect(() => registerSafePublicConfig(store, "mod-a", "__proto__", { x: 1 }, ledger)).toThrow(
      /reserved public config namespace/,
    );

    expect(() =>
      registerSafePublicConfig(store, "mod-a", "stripe", { apiKey: "sk_live_123" }, ledger),
    ).toThrow(/sensitive key/);
  });

  it("MP-15: prevents extensions from hijacking or unscheduling zay:* cron jobs", () => {
    const cron = {
      schedule: vi.fn(),
      unschedule: vi.fn(() => true),
      trigger: vi.fn(async () => {}),
      list: vi.fn(() => []),
      start: vi.fn(),
      stopAll: vi.fn(),
    };
    const ledger = new ExtensionResourceLedger("mod-a");
    const scoped = createScopedCronFacade(cron, "mod-a", ledger);

    expect(() => scoped.schedule("zay:outbox-sweep", "* * * * *", () => {})).toThrow(/reserved/);
    expect(() => scoped.unschedule?.("zay:outbox-sweep")).toThrow(/unowned/);
  });

  it("MP-16: rejects duplicate workflow registration and isolates :after hook errors", async () => {
    const engine = new WorkflowEngine();
    const step = createStep("s1", async (n: number) => stepResponse(n + 1, null));
    const wf = createWorkflow("core-wf", async (input: number, helper) => {
      return helper.runStep(step, input);
    });

    engine.registerWorkflow(wf);
    const conflictingWf = createWorkflow("core-wf", async (input: number) => input * 2);
    expect(() => engine.registerWorkflow(conflictingWf)).toThrow(/already registered/);

    engine.onHook("core-wf:after", () => {
      throw new Error("boom in after hook");
    });

    const result = await engine.execute(wf, 1);
    expect(result.output).toBe(2);
  });
});
