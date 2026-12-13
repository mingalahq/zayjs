import type { LinkStore } from "@zay/db";
import { PostgresLinkStore } from "@zay/db/internal";
import { WorkflowExecutionError } from "@zay/types";
import { describe, expect, it } from "vitest";
import { createTestDbClient, createTestZayKernel } from "../helpers/test-db.js";

describe("createProductsWorkflow Saga (Hooks + LIFO Compensation Rollback)", () => {
  it("creates product, price sets, links, triggers productsCreated hook, and emits product.created", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });

    const defaultChannel = await kernel.modules.salesChannel.create({
      name: "Default Web",
      isDefault: true,
    });

    let hookTriggeredWithCount = 0;
    let emittedHandle = "";

    kernel.workflows.onHook("productsCreated", (payload) => {
      const data = payload as { products: unknown[] };
      hookTriggeredWithCount = data.products.length;
    });

    kernel.events.subscribe("product.created", (payload) => {
      emittedHandle = payload.handle;
    });

    const result = await kernel.workflows.execute(kernel.createProductsWorkflow, {
      title: "Zay Ceramic Mug",
      status: "published",
      variants: [
        {
          title: "Matte White",
          prices: [{ currencyCode: "usd", amount: 1800 }],
        },
      ],
    });

    expect(result.output.product.handle).toBe("zay-ceramic-mug");
    expect(result.output.priceSets).toHaveLength(1);
    expect(result.output.salesChannelIds).toEqual([defaultChannel.id]);
    expect(hookTriggeredWithCount).toBe(1);
    expect(emittedHandle).toBe("zay-ceramic-mug");

    // Verify cross-module RemoteQuery graph hydration
    const graph = await kernel.remoteQuery.graph({
      entity: "product",
      links: ["sales_channel"],
    });
    expect(graph).toHaveLength(1);
    expect((graph[0]?.sales_channel as Array<{ id: string }> | undefined)?.[0]?.id).toBe(
      defaultChannel.id,
    );

    await kernel.shutdown();
  });

  it("rolls back created PriceSets and Product in LIFO order if linking fails", async () => {
    const dbClient = await createTestDbClient();
    const baseStore = new PostgresLinkStore(dbClient.db);
    const failingLinkStore: LinkStore = {
      async create() {
        throw new Error("Simulated link pivot write failure");
      },
      dismiss: (link, l, r) => baseStore.dismiss(link, l, r),
      findByLeftIds: (link, ids) => baseStore.findByLeftIds(link, ids),
      findByRightIds: (link, ids) => baseStore.findByRightIds(link, ids),
    };

    const kernel = await createTestZayKernel(
      {},
      { dbClient, linkStore: failingLinkStore, silentNotifications: true },
    );

    let caught: unknown;

    try {
      await kernel.workflows.execute(kernel.createProductsWorkflow, {
        title: "Orphan-Free Test Product",
        variants: [
          {
            title: "Standard",
            prices: [{ currencyCode: "usd", amount: 1200 }],
          },
        ],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(WorkflowExecutionError);
    const wfErr = caught as WorkflowExecutionError;
    expect(wfErr.failedStep).toBe("link-product-relations-step");
    expect(wfErr.compensations).toEqual([
      { stepName: "create-price-sets-step", status: "compensated" },
      { stepName: "create-product-step", status: "compensated" },
    ]);

    // Confirm zero orphaned products exist after rollback
    const remainingProducts = await kernel.modules.product.list();
    expect(remainingProducts).toHaveLength(0);

    await kernel.shutdown();
  });
});
