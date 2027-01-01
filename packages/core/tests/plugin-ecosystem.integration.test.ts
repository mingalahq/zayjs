import { execFile } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { definePlugin } from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { requirePermission, type ZayHonoEnv } from "../src/rbac/middleware.js";
import { createTestZayKernel } from "./helpers/test-db.js";

const execFileAsync = promisify(execFile);

describe("Plugin Ecosystem & CLI Scaffolding", () => {
  it("scaffolds a complete standalone plugin via create-zay-plugin CLI with AGENTS.md", async () => {
    const cliPath = resolve(process.cwd(), "../create-plugin/dist/cli.js");
    const outDir = await mkdtemp(join(tmpdir(), "zay-e2e-plugin-"));

    try {
      await execFileAsync(process.execPath, [cliPath, "zay-plugin-rewards", outDir]);

      for (const rel of [
        "AGENTS.md",
        "package.json",
        "tsconfig.json",
        "tsup.config.ts",
        "src/index.ts",
        "src/admin.tsx",
      ]) {
        await expect(access(join(outDir, rel))).resolves.toBeUndefined();
      }
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });

  it("allows an external plugin to hook into completeCart and order.placed while enforcing RBAC", async () => {
    const pointsLedger = new Map<string, number>();
    let hookSeenOrderId = "";

    const rewardsPlugin = definePlugin<Hono<ZayHonoEnv>>({
      name: "zay-plugin-rewards",
      version: "1.0.0",
      permissions: [{ key: "rewards:read", description: "Read reward ledger", module: "rewards" }],
      setup(ctx) {
        ctx.workflows.onHook("orderCreated", (payload) => {
          const data = payload as { order: { id: string } };
          hookSeenOrderId = data.order.id;
        });

        ctx.events.subscribe("order.placed", (payload) => {
          const earned = Math.floor((payload.total ?? 0) / 100);
          pointsLedger.set(payload.orderId, earned);
        });

        const adminRouter = new Hono<ZayHonoEnv>();
        adminRouter.get("/ledger", requirePermission(ctx.rbac, "rewards:read"), (c) =>
          c.json({ entries: Object.fromEntries(pointsLedger.entries()) }),
        );
        ctx.mountAdminRouter("/rewards", adminRouter);
      },
    });

    const kernel = await createTestZayKernel(
      { plugins: [rewardsPlugin] },
      {
        silentNotifications: true,
        authMiddleware: async (c, next) => {
          const role = c.req.header("x-zay-role");

          if (role) {
            c.set("principal", { id: "usr_1", roles: [role] });
          }

          await next();
        },
      },
    );

    const region = await kernel.modules.region.create({ name: "US", currencyCode: "usd" });
    const prod = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Rewardable Tee",
      status: "published",
      variants: [
        { title: "M", manageInventory: false, prices: [{ currencyCode: "usd", amount: 4000 }] },
      ],
    });
    const cart = await kernel.modules.cart.create({ regionId: region.id });
    await kernel.modules.cart.addLineItem(cart.id, {
      variantId: prod.output.product.variants[0]!.id,
      quantity: 1,
    });

    const completed = await kernel.workflows.execute(kernel.coreWorkflows.completeCart, {
      cartId: cart.id,
    });
    expect(hookSeenOrderId).toBe(completed.output.order.id);
    expect(pointsLedger.get(completed.output.order.id)).toBeGreaterThan(0);

    // Viewer blocked, super_admin allowed
    expect(
      (
        await kernel.app.request("/admin/rewards/ledger", {
          headers: { "x-zay-role": "viewer" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await kernel.app.request("/admin/rewards/ledger", {
          headers: { "x-zay-role": "super_admin" },
        })
      ).status,
    ).toBe(200);

    await kernel.shutdown();
  });
});
