import { definePlugin } from "@zay/types";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { ZayHonoEnv } from "../src/rbac/middleware.js";
import { createTestZayKernel } from "./helpers/test-db.js";

describe("Unicode Handles & Standardized Plugin Contracts", () => {
  it("generates Myanmar/Unicode handles and resolves duplicate collisions safely", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });
    const { product } = kernel.modules;

    const p1 = await product.create({ title: "မြန်မာ့ လက်ဖက်" });
    expect(p1.handle).toBe("မြန်မာ့-လက်ဖက်");

    // Duplicate title auto-disambiguates
    const p2 = await product.create({ title: "မြန်မာ့ လက်ဖက်" });
    expect(p2.handle).toBe("မြန်မာ့-လက်ဖက်-2");

    // Even after soft-deleting p1, p1's handle stays reserved (Postgres unique constraint parity)
    await product.delete(p1.id);
    const p3 = await product.create({ title: "မြန်မာ့ လက်ဖက်" });
    expect(p3.handle).toBe("မြန်မာ့-လက်ဖက်-3");

    // Explicit Unicode handles pass Zod validation and reject conflicting duplicates
    const p4 = await product.create({
      title: "Café Crème",
      handle: "café-crème",
    });
    expect(p4.handle).toBe("café-crème");
    await expect(product.create({ title: "Other", handle: "café-crème" })).rejects.toThrow(
      /already in use/i,
    );

    // Collections and categories share the same Unicode + collision guarantees
    const c1 = await product.createCollection({ title: "မိုးရာသီ အထူး" });
    const c2 = await product.createCollection({ title: "မိုးရာသီ အထူး" });
    expect(c1.handle).toBe("မိုးရာသီ-အထူး");
    expect(c2.handle).toBe("မိုးရာသီ-အထူး-2");

    const cat1 = await product.createCategory({ name: "လက်ဖက်ခြောက်" });
    const cat2 = await product.createCategory({ name: "လက်ဖက်ခြောက်" });
    expect(cat1.handle).toBe("လက်ဖက်ခြောက်");
    expect(cat2.handle).toBe("လက်ဖက်ခြောက်-2");

    await kernel.shutdown();
  });

  it("orders plugins topologically by dependencies, tears down in reverse order, and exposes capabilities", async () => {
    const initOrder: string[] = [];
    const teardownOrder: string[] = [];

    const pluginB = definePlugin<Hono<ZayHonoEnv>>({
      name: "@mgl/b-analytics",
      version: "1.0.0",
      compatibility: { core: "^0.1.0" },
      dependencies: { "@mgl/a-base": "^1.0.0" },
      capabilities: ["analytics"],
      setup() {
        initOrder.push("b");
      },
      teardown() {
        teardownOrder.push("b");
      },
    });

    const pluginA = definePlugin<Hono<ZayHonoEnv>>({
      name: "@mgl/a-base",
      version: "1.2.0",
      compatibility: { core: "^0.1.0" },
      capabilities: ["base"],
      setup() {
        initOrder.push("a");
      },
      teardown() {
        teardownOrder.push("a");
      },
    });

    const kernel = await createTestZayKernel(
      {
        // Passed dependent before dependency on purpose to prove topological ordering
        plugins: [pluginB, pluginA],
      },
      {
        silentNotifications: true,
        authMiddleware: async (c, next) => {
          c.set("principal", { id: "usr_admin", roles: ["super_admin"] });
          await next();
        },
      },
    );

    expect(initOrder).toEqual(["a", "b"]);

    const metaRes = await kernel.app.request("/admin/kernel/meta");
    expect(metaRes.status).toBe(200);
    const { data: meta } = (await metaRes.json()) as {
      data: {
        plugins: Array<{ name: string; capabilities: string[]; dependencies: string[] }>;
      };
    };
    const bMeta = meta.plugins.find((p) => p.name === "@mgl/b-analytics");
    expect(bMeta?.capabilities).toEqual(["analytics"]);
    expect(bMeta?.dependencies).toEqual(["@mgl/a-base"]);

    await kernel.shutdown();
    expect(teardownOrder).toEqual(["b", "a"]);
  });

  it("rejects incompatible core versions, missing dependencies, SemVer mismatches, and cycles", async () => {
    const incompatible = definePlugin({
      name: "@mgl/future",
      version: "1.0.0",
      compatibility: { core: ">=2.0.0" },
      setup() {},
    });
    await expect(
      createTestZayKernel({ plugins: [incompatible] }, { silentNotifications: true }),
    ).rejects.toThrow(/requires @zay\/core matching/i);

    const missingDep = definePlugin({
      name: "@mgl/orphan",
      version: "1.0.0",
      dependencies: ["@mgl/nonexistent"],
      setup() {},
    });
    await expect(
      createTestZayKernel({ plugins: [missingDep] }, { silentNotifications: true }),
    ).rejects.toThrow(/missing plugin dependency/i);

    const mismatchBase = definePlugin({
      name: "@mgl/base",
      version: "0.5.0",
      setup() {},
    });
    const mismatchConsumer = definePlugin({
      name: "@mgl/consumer",
      version: "1.0.0",
      dependencies: { "@mgl/base": "^1.0.0" },
      setup() {},
    });
    await expect(
      createTestZayKernel(
        { plugins: [mismatchBase, mismatchConsumer] },
        { silentNotifications: true },
      ),
    ).rejects.toThrow(/requires dependency "@mgl\/base" \(\^1\.0\.0\), found "0\.5\.0"/);

    const cycle1 = definePlugin({
      name: "@mgl/cycle-1",
      version: "1.0.0",
      dependencies: ["@mgl/cycle-2"],
      setup() {},
    });
    const cycle2 = definePlugin({
      name: "@mgl/cycle-2",
      version: "1.0.0",
      dependencies: ["@mgl/cycle-1"],
      setup() {},
    });
    await expect(
      createTestZayKernel({ plugins: [cycle1, cycle2] }, { silentNotifications: true }),
    ).rejects.toThrow(/Circular plugin dependency detected/i);
  });
});
