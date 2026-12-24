import { describe, expect, it, vi } from "vitest";
import { isPrivateOrReservedIp } from "../../src/events/webhook-url-guard.js";
import {
  assertSafeExtensionRole,
  createScopedProviderFacade,
  createScopedWorkflowFacade,
} from "../../src/kernel/extension-security.js";
import { ExtensionResourceLedger } from "../../src/kernel/lifecycle.js";
import {
  ModuleDatabaseIsolationError,
  type ModuleDatabaseScope,
  validateModuleSqlScope,
} from "../../src/kernel/module-db-guard.js";
import { LocalDiskStorageProvider } from "../../src/providers/defaults/local-disk-storage.provider.js";
import { ProviderRegistry } from "../../src/providers/registry.js";
import { createStep, createWorkflow } from "../../src/workflows/engine/builders.js";
import { WorkflowEngine } from "../../src/workflows/engine/engine.js";

const SCOPED_MODULE: ModuleDatabaseScope = {
  moduleName: "loyalty",
  tablePrefix: "mod_loyalty_",
  ownedTables: ["mod_loyalty_points"],
  trustLevel: "scoped",
  readAccess: ["product"],
};

describe("@zay/core architecture & security regressions", () => {
  describe("SQL isolation guard (module-db-guard)", () => {
    it("blocks nested block comment bypasses", () => {
      const payload = `SELECT 1 /* /* */ ' */ ; DELETE FROM "order"; -- '`;

      expect(() => validateModuleSqlScope(payload, SCOPED_MODULE)).toThrow(
        ModuleDatabaseIsolationError,
      );
    });

    it("blocks unlexed double-quoted identifier bypasses", () => {
      const payload = `SELECT 1 AS "a'b" ; DELETE FROM "order" -- '`;

      expect(() => validateModuleSqlScope(payload, SCOPED_MODULE)).toThrow(
        ModuleDatabaseIsolationError,
      );
    });

    it("blocks inner subquery CTE alias shadowing of unpermitted tables", () => {
      const payload = "SELECT * FROM users WHERE EXISTS (WITH users AS (SELECT 1) SELECT 1)";

      expect(() => validateModuleSqlScope(payload, SCOPED_MODULE)).toThrow(
        ModuleDatabaseIsolationError,
      );
    });

    it("allows legitimate top-level CTEs referencing owned tables", () => {
      const query =
        "WITH recent_pts AS (SELECT * FROM mod_loyalty_points) SELECT * FROM recent_pts";

      expect(() => validateModuleSqlScope(query, SCOPED_MODULE)).not.toThrow();
    });

    it("blocks multi-table TRUNCATE/DROP, non-public writes, set_config, and unterminated tokens", () => {
      expect(() =>
        validateModuleSqlScope('TRUNCATE mod_loyalty_points, "order"', SCOPED_MODULE),
      ).toThrow(ModuleDatabaseIsolationError);
      expect(() =>
        validateModuleSqlScope('DROP TABLE mod_loyalty_points, "order"', SCOPED_MODULE),
      ).toThrow(ModuleDatabaseIsolationError);
      expect(() =>
        validateModuleSqlScope("DELETE FROM pg_catalog.mod_loyalty_points", SCOPED_MODULE),
      ).toThrow(ModuleDatabaseIsolationError);
      expect(() =>
        validateModuleSqlScope(
          "SELECT set_config('search_path', 'pg_catalog', false)",
          SCOPED_MODULE,
        ),
      ).toThrow(ModuleDatabaseIsolationError);
      expect(() =>
        validateModuleSqlScope("SELECT 1 /* unterminated comment", SCOPED_MODULE),
      ).toThrow(ModuleDatabaseIsolationError);
    });
  });

  describe("IPv6 SSRF guard (webhook-url-guard)", () => {
    it("blocks embedded-IPv4, NAT64, 6to4, Teredo, site-local, and discard IPv6 addresses", () => {
      expect(isPrivateOrReservedIp("0::ffff:127.0.0.1")).toBe(true);
      expect(isPrivateOrReservedIp("::127.0.0.1")).toBe(true);
      expect(isPrivateOrReservedIp("64:ff9b::127.0.0.1")).toBe(true);
      expect(isPrivateOrReservedIp("64:ff9b:1::1")).toBe(true);
      expect(isPrivateOrReservedIp("2002:7f00:0001::1")).toBe(true);
      expect(isPrivateOrReservedIp("2001::1")).toBe(true);
      expect(isPrivateOrReservedIp("fec0::1")).toBe(true);
      expect(isPrivateOrReservedIp("100::1")).toBe(true);
      expect(isPrivateOrReservedIp("2606:4700:4700::1111")).toBe(false);
    });
  });

  describe("Extension security facades", () => {
    it("prevents extensions from shutting down global kernel providers", () => {
      const registry = new ProviderRegistry();
      const ledger = new ExtensionResourceLedger("ext-a");
      const facade = createScopedProviderFacade(registry, "ext-a", ledger);

      expect(() => facade.shutdownAll?.()).toThrow(/cannot shut down global kernel providers/i);
    });

    it("rejects core permissions and untrimmed wildcards in extension roles", () => {
      expect(() =>
        assertSafeExtensionRole("ext-a", {
          id: "ext_admin",
          name: "Ext Admin",
          description: "Attempted core escalation",
          permissions: ["orders:*"],
        }),
      ).toThrow(/cannot grant core permission/i);

      expect(() =>
        assertSafeExtensionRole("ext-a", {
          id: "ext_star",
          name: "Ext Star",
          description: "Attempted wildcard escalation",
          permissions: [" *" as "orders:read"],
        }),
      ).toThrow(/cannot grant wildcard permission/i);
    });

    it("unsubscribes module workflow hooks on ledger rollback", async () => {
      const engine = new WorkflowEngine();
      const ledger = new ExtensionResourceLedger("ext-a");
      const facade = createScopedWorkflowFacade(engine, ledger);

      const hookSpy = vi.fn();
      facade.onHook("demo:after", hookSpy);

      await ledger.rollbackAll();

      const step = createStep("noop", async () => "ok");
      const wf = createWorkflow("demo", async (_i: undefined, h) => h.runStep(step, undefined), [
        step,
      ]);
      await engine.execute(wf, undefined);

      expect(hookSpy).not.toHaveBeenCalled();
    });
  });

  describe("WorkflowEngine reliability", () => {
    it("does not roll back committed steps when recordFinish('completed') fails", async () => {
      const compensateSpy = vi.fn();
      const step = createStep(
        "commit-step",
        async () => "committed",
        async () => {
          compensateSpy();
        },
      );
      const wf = createWorkflow(
        "postCommitTest",
        async (_i: undefined, h) => h.runStep(step, undefined),
        [step],
      );

      const fakeRepo = {
        recordStart: vi.fn().mockResolvedValue(undefined),
        recordStepStart: vi.fn().mockResolvedValue(undefined),
        recordStepComplete: vi.fn().mockResolvedValue(undefined),
        recordFinish: vi.fn().mockRejectedValue(new Error("transient DB blip")),
        markExecutionStatus: vi.fn().mockResolvedValue(undefined),
        markStepCompensation: vi.fn().mockResolvedValue(undefined),
        findById: vi.fn().mockResolvedValue(null),
        listSteps: vi.fn().mockResolvedValue([]),
        listStale: vi.fn().mockResolvedValue([]),
        list: vi.fn().mockResolvedValue([]),
      };

      const engine = new WorkflowEngine(fakeRepo as never);

      await expect(engine.execute(wf, undefined)).rejects.toThrow(/recordFinish:completed/);
      expect(compensateSpy).not.toHaveBeenCalled();
    });

    it("rejects resuming an execution that is already in 'compensating' status", async () => {
      const step = createStep("s1", async () => "ok");
      const wf = createWorkflow(
        "resumeGuard",
        async (_i: undefined, h) => h.runStep(step, undefined),
        [step],
      );

      const fakeRepo = {
        findById: vi.fn().mockResolvedValue({
          id: "wf_comp_1",
          workflowName: "resumeGuard",
          status: "compensating",
          executedSteps: [],
          compensations: [],
          metadata: {},
          createdAt: new Date().toISOString(),
        }),
        listSteps: vi.fn().mockResolvedValue([]),
      };

      const engine = new WorkflowEngine(fakeRepo as never);

      await expect(
        engine.execute(wf, undefined, undefined, { resumeExecutionId: "wf_comp_1" }),
      ).rejects.toThrow(/already in "compensating" status/);
    });
  });

  describe("ProviderRegistry & LocalDiskStorageProvider", () => {
    it("prefers configured default notification provider in getNotificationByChannel", () => {
      const registry = new ProviderRegistry();
      const first = {
        id: "email-a",
        channels: ["email"],
        send: vi.fn().mockResolvedValue({ sent: true }),
      };
      const second = {
        id: "email-b",
        channels: ["email"],
        send: vi.fn().mockResolvedValue({ sent: true }),
      };

      registry.register("notification", first);
      registry.register("notification", second);
      registry.setDefault("notification", "email-b");

      expect(registry.getNotificationByChannel("email").id).toBe("email-b");
    });

    it("rejects empty or dot storage keys targeting rootDir", async () => {
      const storage = new LocalDiskStorageProvider("/tmp/zay-test-uploads");

      await expect(storage.delete("")).rejects.toThrow(/outside root directory/);
      await expect(storage.delete(".")).rejects.toThrow(/outside root directory/);
    });
  });
});
