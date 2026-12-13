import type { MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ZayHonoEnv } from "../src/index.js";
import { createTestZayKernel, type ZayKernelTestHandle } from "./helpers/test-db.js";

const testAuthMiddleware: MiddlewareHandler<ZayHonoEnv> = async (c, next) => {
  if (!c.get("principal")) {
    const role = c.req.header("x-test-role");

    if (role) {
      c.set("principal", {
        id: "usr_test",
        email: "admin@test.local",
        roles: [role],
      });
    }
  }

  await next();
};

describe("Inventory Variant Auto-Linking & Provisioning", () => {
  let kernel: ZayKernelTestHandle;

  beforeAll(async () => {
    kernel = await createTestZayKernel(
      {},
      { silentNotifications: true, authMiddleware: testAuthMiddleware },
    );
  });

  afterAll(async () => {
    await kernel.shutdown();
  });

  it("links product_variant <-> inventory_item when variantId is passed to POST /admin/inventory-items", async () => {
    const productRes = await kernel.app.request("/admin/products", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "super_admin",
      },
      body: JSON.stringify({
        title: "Manual Link Jacket",
        status: "published",
        variants: [{ title: "Black / M", sku: "JKT-BLK-M", prices: [] }],
      }),
    });
    expect(productRes.status).toBe(201);
    const {
      data: { product },
    } = (await productRes.json()) as {
      data: { product: { id: string; variants: Array<{ id: string; sku: string }> } };
    };
    const variantId = product.variants[0]!.id;

    const invRes = await kernel.app.request("/admin/inventory-items", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "super_admin",
      },
      body: JSON.stringify({
        title: "Manual Link Jacket (Black / M)",
        sku: "JKT-BLK-M",
        requiresShipping: true,
        variantId,
      }),
    });
    expect(invRes.status).toBe(201);
    const {
      data: { inventory_item, linked_variant_id },
    } = (await invRes.json()) as {
      data: {
        inventory_item: { id: string; sku: string };
        linked_variant_id?: string;
      };
    };
    expect(linked_variant_id).toBe(variantId);

    const { map } = await kernel.linkRegistry.findLinkedIds("product_variant", "inventory_item", [
      variantId,
    ]);
    expect(map.get(variantId)).toEqual([inventory_item.id]);
  });

  it("auto-creates and links an inventory item when POST /admin/products sets autoCreateInventory: true", async () => {
    const productRes = await kernel.app.request("/admin/products", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-role": "super_admin",
      },
      body: JSON.stringify({
        title: "Auto Stock Shirt",
        status: "published",
        autoCreateInventory: true,
        variants: [{ title: "White / L", sku: "SHIRT-WHT-L", prices: [] }],
      }),
    });
    expect(productRes.status).toBe(201);
    const {
      data: { product },
    } = (await productRes.json()) as {
      data: { product: { id: string; variants: Array<{ id: string; sku: string }> } };
    };
    const variantId = product.variants[0]!.id;

    const { map } = await kernel.linkRegistry.findLinkedIds("product_variant", "inventory_item", [
      variantId,
    ]);
    const linkedIds = map.get(variantId) ?? [];
    expect(linkedIds).toHaveLength(1);

    const item = await kernel.modules.inventory.retrieveItem(linkedIds[0]!);
    expect(item?.sku).toBe("SHIRT-WHT-L");
    expect(item?.title).toBe("Auto Stock Shirt (White / L)");
  });
});
