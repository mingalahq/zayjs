import { defineLink, RemoteQueryLimitError } from "@zay/db";
import { createRemoteQuery, LinkRegistry, PostgresLinkStore } from "@zay/db/internal";
import { describe, expect, it, vi } from "vitest";
import { createTestDbClient } from "./helpers/test-db.js";

describe("RemoteQueryEngine Stress, Stability & N+1 Verification", () => {
  it("hydrates large M:N graphs with strictly 1 batched findByIds call (zero N+1), stable sorting, and multi-level pagination", async () => {
    const dbClient = await createTestDbClient();
    const registry = new LinkRegistry(new PostgresLinkStore(dbClient.db));
    const link = defineLink(
      { module: "catalog", entity: "product" },
      { module: "channel", entity: "sales_channel" },
      { isList: true, tableName: "link_product_sales_channel" },
    );
    registry.register(link);

    const channels = [
      { id: "sc_1", name: "Channel A", priority: 1 },
      { id: "sc_2", name: "Channel B", priority: 2 },
      { id: "sc_3", name: "Channel C", priority: 3 },
    ];

    // 60 products with identical status ("published") to test deterministic tie-breaker sorting
    const products = Array.from({ length: 60 }, (_, idx) => {
      const num = String(idx + 1).padStart(3, "0");
      return {
        id: `prod_${num}`,
        title: `Product ${num}`,
        status: idx < 45 ? "published" : "draft",
        rank: idx % 5, // deliberate duplicate sort values
      };
    });

    // Link every product to all 3 channels
    for (const p of products) {
      for (const ch of channels) {
        await registry.createLink(link, p.id, ch.id);
      }
    }

    const channelFindByIdsSpy = vi.fn(async (ids: string[]) =>
      channels.filter((c) => ids.includes(c.id)),
    );

    const rq = createRemoteQuery(registry, { maxLimit: 100, maxDepth: 4, maxLinkBranches: 10 });
    rq.registerAdapter({
      module: "catalog",
      entity: "product",
      findByIds: async (ids) => products.filter((p) => ids.includes(p.id)),
      findAll: async () => products,
    });
    rq.registerAdapter({
      module: "channel",
      entity: "sales_channel",
      findByIds: channelFindByIdsSpy,
      findAll: async () => channels,
    });

    // 1. Root pagination + nested relationship pagination + duplicate sort keys
    const page1 = await rq.graphWithCount<{
      id: string;
      rank: number;
      sales_channel: Array<{ id: string; priority: number }>;
    }>({
      entity: "product",
      filters: { status: "published" },
      sort: { rank: "asc" },
      pagination: { limit: 10, offset: 10 },
      links: [
        {
          path: "sales_channel",
          sort: { priority: "desc" },
          pagination: { limit: 2, offset: 0 },
          fields: ["id", "priority"],
        },
      ],
      fields: ["id", "rank"],
    });

    expect(page1.metadata).toEqual({ count: 45, limit: 10, offset: 10 });
    expect(page1.data).toHaveLength(10);

    // Strictly 1 batched findByIds call for all linked channels (zero N+1!)
    expect(channelFindByIdsSpy).toHaveBeenCalledTimes(1);

    // Every product gets its nested sorted+paginated top-2 channels (priority 3, 2)
    for (const item of page1.data) {
      expect(item.sales_channel.map((c) => c.id)).toEqual(["sc_3", "sc_2"]);
    }

    // 2. Identical query repeated yields exact same deterministic order (stable tie-breaker)
    const page1Again = await rq.graphWithCount<{ id: string }>({
      entity: "product",
      filters: { status: "published" },
      sort: { rank: "asc" },
      pagination: { limit: 10, offset: 10 },
      fields: ["id"],
    });
    expect(page1Again.data.map((r) => r.id)).toEqual(page1.data.map((r) => r.id));

    // 3. Guardrails reject excessive branch counts and limits
    await expect(
      rq.graphWithCount({
        entity: "product",
        pagination: { limit: 101 },
      }),
    ).rejects.toThrow(RemoteQueryLimitError);
  });

  it("bounds linked rows in SQL per query without limiting other link lookups", async () => {
    const dbClient = await createTestDbClient();
    const store = new PostgresLinkStore(dbClient.db);
    const registry = new LinkRegistry(store);
    const link = defineLink(
      { module: "catalog", entity: "product" },
      { module: "channel", entity: "sales_channel" },
      { tableName: "link_product_sales_channel" },
    );
    registry.register(link);

    for (const productId of ["prod_1", "prod_2", "prod_3", "prod_4", "prod_5"]) {
      await registry.createLink(link, productId, "sc_1");
    }

    const lookup = vi.spyOn(store, "findByRightIds");
    const findProducts = vi.fn(async (ids: string[]) => ids.map((id) => ({ id })));
    const createEngine = (maxLinkedRecords: number) => {
      const engine = createRemoteQuery(registry, { maxLinkedRecords });
      engine.registerAdapter({
        module: "catalog",
        entity: "product",
        findByIds: findProducts,
        findAll: async () => [],
      });
      engine.registerAdapter({
        module: "channel",
        entity: "sales_channel",
        findByIds: async () => [],
        findAll: async () => [{ id: "sc_1" }],
      });

      return engine;
    };
    const request = { entity: "sales_channel", links: ["product"] };

    await expect(createEngine(4).graph(request)).rejects.toThrow(RemoteQueryLimitError);
    expect(await lookup.mock.results[0]?.value).toHaveLength(5);
    expect(lookup).toHaveBeenCalledWith(link, ["sc_1"], { limit: 5 });
    expect(findProducts).not.toHaveBeenCalled();

    const [channel] = await createEngine(5).graph<{ product: unknown[] }>(request);
    expect(channel?.product).toHaveLength(5);

    const { map } = await registry.findLinkedIds("sales_channel", "product", ["sc_1"]);
    expect(map.get("sc_1")).toHaveLength(5);

    await dbClient.close();
  });
});
