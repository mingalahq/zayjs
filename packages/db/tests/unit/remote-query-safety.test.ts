import type { RemoteQueryAdapter } from "@zay/types";
import { describe, expect, it, vi } from "vitest";
import {
  AmbiguousEntityError,
  DuplicateLinkRegistrationError,
  defineLink,
  RemoteQueryFilterError,
  RemoteQueryLimitError,
} from "../../src/index.js";
import {
  createDrizzleRemoteQueryAdapter,
  LinkRegistry,
  type LinkStore,
  products,
  RemoteQueryEngine,
} from "../../src/internal.js";

type Row = Record<string, unknown> & { id: string };

function createAdapter(
  module: string,
  entity: string,
  rows: Row[],
  extra: Partial<RemoteQueryAdapter> = {},
): RemoteQueryAdapter {
  return {
    module,
    entity,
    findByIds: async (ids) => rows.filter((row) => ids.includes(row.id)),
    findAll: async () => rows,
    ...extra,
  };
}

/** Links every requested source to one target ID per pivot table. */
function createRegistry(targetIdByTable: Record<string, string> = {}): LinkRegistry {
  const store: LinkStore = {
    create: async () => {
      throw new Error("not used");
    },
    dismiss: async () => false,
    findByLeftIds: async (link, leftIds) =>
      leftIds.map((leftId) => ({
        id: `${link.tableName}:${leftId}`,
        leftId,
        rightId: targetIdByTable[link.tableName] ?? "",
        createdAt: new Date(0),
        deletedAt: null,
      })),
    findByRightIds: async () => [],
  };

  return new LinkRegistry(store);
}

describe("RemoteQueryEngine entity identity", () => {
  it("accepts one entity name from several modules and resolves qualified names", async () => {
    const engine = new RemoteQueryEngine(createRegistry());
    engine.registerAdapter(createAdapter("blog", "tag", [{ id: "blog_1" }]));
    engine.registerAdapter(createAdapter("shop", "tag", [{ id: "shop_1" }]));

    expect(await engine.graph({ entity: "blog.tag" })).toEqual([{ id: "blog_1" }]);
    expect(await engine.graph({ entity: "shop.tag" })).toEqual([{ id: "shop_1" }]);
    await expect(engine.graph({ entity: "tag" })).rejects.toThrow(AmbiguousEntityError);
  });

  it("keeps unqualified names working and rejects duplicates within a module", async () => {
    const engine = new RemoteQueryEngine(createRegistry());
    engine.registerAdapter(createAdapter("blog", "tag", [{ id: "blog_1" }]));

    expect(await engine.graph({ entity: "tag" })).toEqual([{ id: "blog_1" }]);
    expect(() => engine.registerAdapter(createAdapter("blog", "tag", []))).toThrow(
      /already registered/,
    );
    await expect(engine.graph({ entity: "shop.tag" })).rejects.toThrow(/No RemoteQueryAdapter/);
  });

  it("traverses qualified links and rejects two links that write the same property", async () => {
    const registry = createRegistry({ link_blog: "blog_1", link_shop: "shop_1" });
    const post = { module: "content", entity: "post" };
    registry.register(
      defineLink(post, { module: "blog", entity: "tag" }, { tableName: "link_blog" }),
    );
    registry.register(
      defineLink(post, { module: "shop", entity: "tag" }, { tableName: "link_shop" }),
    );
    const engine = new RemoteQueryEngine(registry);
    engine.registerAdapter(createAdapter("content", "post", [{ id: "post_1" }]));
    engine.registerAdapter(createAdapter("blog", "tag", [{ id: "blog_1" }]));
    engine.registerAdapter(createAdapter("shop", "tag", [{ id: "shop_1" }]));

    expect(await engine.graph({ entity: "post", links: ["shop.tag"] })).toEqual([
      { id: "post_1", tag: [{ id: "shop_1" }] },
    ]);
    await expect(engine.graph({ entity: "post", links: ["tag"] })).rejects.toThrow(
      /Multiple links connect/,
    );
    await expect(engine.graph({ entity: "post", links: ["blog.tag", "shop.tag"] })).rejects.toThrow(
      AmbiguousEntityError,
    );
  });

  it("matches link and adapter modules that need identifier normalization", async () => {
    const registry = createRegistry({ link_card: "card_1" });
    registry.register(
      defineLink(
        { module: "customer", entity: "customer" },
        { module: "loyalty-program", entity: "card" },
        { tableName: "link_card" },
      ),
    );
    const engine = new RemoteQueryEngine(registry);
    engine.registerAdapter(createAdapter("customer", "customer", [{ id: "cus_1" }]));
    engine.registerAdapter(createAdapter("loyalty-program", "card", [{ id: "card_1" }]));
    engine.registerAdapter(createAdapter("payments", "card", [{ id: "card_other" }]));

    // The link names its module, so the shared entity name stays unambiguous here.
    const expected = [{ id: "cus_1", card: [{ id: "card_1" }] }];
    expect(await engine.graph({ entity: "customer", links: ["card"] })).toEqual(expected);
    expect(await engine.graph({ entity: "customer", links: ["loyalty-program.card"] })).toEqual(
      expected,
    );
  });

  it("prefers existing dot-path hops over a module with the same name", async () => {
    const registry = createRegistry({ link_price: "price_1" });
    registry.register(
      defineLink(
        { module: "product", entity: "product_variant" },
        { module: "pricing", entity: "price_set" },
        { tableName: "link_price" },
      ),
    );
    const engine = new RemoteQueryEngine(registry);
    engine.registerAdapter(
      createAdapter("product", "product", [{ id: "prod_1", variants: [{ id: "var_1" }] }], {
        embeddedRelations: { variants: "product_variant" },
      }),
    );
    engine.registerAdapter(createAdapter("product", "product_variant", []));
    engine.registerAdapter(createAdapter("pricing", "price_set", [{ id: "price_1" }]));
    engine.registerAdapter(createAdapter("variants", "price_set", [{ id: "wrong" }]));

    expect(await engine.graph({ entity: "product", links: ["variants.price_set"] })).toEqual([
      { id: "prod_1", variants: [{ id: "var_1", price_set: [{ id: "price_1" }] }] },
    ]);
  });
});

describe("RemoteQueryEngine query safety", () => {
  const rows = [{ id: "a", title: "Alpha" }];

  it.each([
    ["unsupported operator", { title: { $regex: "A" } }],
    ["operators mixed with fields", { title: { $eq: "A", nested: 1 } }],
    ["non-array $in", { title: { $in: "A" } }],
    ["undefined operand", { title: { $eq: undefined } }],
    ["empty condition", { title: {} }],
  ])("rejects %s before querying", async (_label, filters) => {
    const findAll = vi.fn(async () => rows);
    const engine = new RemoteQueryEngine(createRegistry());
    engine.registerAdapter(createAdapter("m", "item", rows, { findAll }));

    await expect(engine.graph({ entity: "item", filters })).rejects.toThrow(RemoteQueryFilterError);
    expect(findAll).not.toHaveBeenCalled();
  });

  it("rejects unknown filter and sort fields when the adapter declares its fields", async () => {
    const engine = new RemoteQueryEngine(createRegistry());
    engine.registerAdapter(createAdapter("m", "item", rows, { fields: ["id", "title"] }));

    await expect(engine.graph({ entity: "item", filters: { titel: "Alpha" } })).rejects.toThrow(
      /Unknown field "titel"/,
    );
    await expect(engine.graph({ entity: "item", sort: { titel: "asc" } })).rejects.toThrow(
      RemoteQueryFilterError,
    );
    expect(await engine.graph({ entity: "item", filters: { title: "Alpha" } })).toHaveLength(1);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])("rejects %s pagination", async (value) => {
    const engine = new RemoteQueryEngine(createRegistry());
    engine.registerAdapter(createAdapter("m", "item", rows));

    for (const pagination of [{ limit: value }, { offset: value }]) {
      await expect(engine.graph({ entity: "item", pagination })).rejects.toThrow(
        RemoteQueryLimitError,
      );
    }
  });

  it("bounds fallback reads and fails instead of returning a partial result", async () => {
    const all = Array.from({ length: 30 }, (_, index) => ({ id: `row_${index}` }));
    const findAll = vi.fn(async (_filters?: unknown, options?: { limit?: number }) =>
      all.slice(0, options?.limit),
    );
    const small = new RemoteQueryEngine(createRegistry(), { maxLimit: 2 });
    small.registerAdapter(createAdapter("m", "item", all, { findAll }));

    await expect(small.graph({ entity: "item" })).rejects.toThrow(RemoteQueryLimitError);
    expect(findAll).toHaveBeenCalledWith(undefined, { limit: 21 });

    const exact = new RemoteQueryEngine(createRegistry(), { maxLimit: 3 });
    exact.registerAdapter(createAdapter("m", "item", all, { findAll }));
    const result = await exact.graphWithCount({ entity: "item" });
    expect(result.metadata.count).toBe(30);
    expect(result.data).toHaveLength(3);
  });

  it("uses the fallback when the adapter declines a pushdown", async () => {
    const query = vi.fn(async () => []);
    const engine = new RemoteQueryEngine(createRegistry());
    engine.registerAdapter(createAdapter("m", "item", rows, { query, canQuery: () => false }));

    expect(await engine.graph({ entity: "item" })).toEqual(rows);
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects invalid input in the Drizzle adapter instead of dropping the condition", async () => {
    const adapter = createDrizzleRemoteQueryAdapter({
      db: {} as Parameters<typeof createDrizzleRemoteQueryAdapter>[0]["db"],
      table: products,
      module: "product",
      entity: "product",
      idColumn: products.id,
      columns: { id: products.id, title: products.title },
    });

    await expect(adapter.findAll({ handle: "x" })).rejects.toThrow(RemoteQueryFilterError);
    await expect(adapter.findAll({ constructor: "x" })).rejects.toThrow(RemoteQueryFilterError);
    await expect(adapter.count?.({ title: { $like: "x" } })).rejects.toThrow(
      RemoteQueryFilterError,
    );
  });
});

describe("LinkRegistry replacement", () => {
  const link = (entity: string, tableName: string) =>
    defineLink({ module: "a", entity: "x" }, { module: "b", entity }, { tableName });

  it("swaps the definition on the same table", () => {
    const registry = createRegistry();
    registry.register(link("y", "link_one"));
    const replacement = link("z", "link_one");
    registry.replace(replacement);

    expect(registry.list()).toEqual([replacement]);
    expect(registry.findLinkBetween("x", "y")).toBeUndefined();
    expect(registry.findLinkBetween("x", "z")?.link).toBe(replacement);
  });

  it("rejects a name owned by another table and leaves the registry unchanged", () => {
    const registry = createRegistry();
    const original = link("y", "link_one");
    registry.register(original);

    expect(() => registry.replace(link("y", "link_two"))).toThrow(DuplicateLinkRegistrationError);
    expect(registry.list()).toEqual([original]);

    registry.unregister("link_one");
    registry.replace(link("y", "link_two"));
    expect(registry.list().map((item) => item.tableName)).toEqual(["link_two"]);
  });
});
