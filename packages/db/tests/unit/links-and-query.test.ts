import type { RemoteQueryAdapter } from "@zay/types";
import { describe, expect, it } from "vitest";
import {
  AmbiguousLinkError,
  DuplicateLinkRegistrationError,
  defineLink,
  generateEntityId,
  getLinkTableName,
  RemoteQueryLimitError,
} from "../../src/index.js";
import { LinkRegistry, RemoteQueryEngine } from "../../src/internal.js";

describe("@zay/db ID generation and defineLink", () => {
  it("generates unique prefixed entity IDs", () => {
    const a = generateEntityId("prod");
    const b = generateEntityId("prod");
    expect(a.startsWith("prod_")).toBe(true);
    expect(b.startsWith("prod_")).toBe(true);
    expect(a).not.toBe(b);
  });

  it("derives deterministic pivot table names via defineLink and getLinkTableName", () => {
    const link = defineLink(
      { module: "product", entity: "product" },
      { module: "sales_channel", entity: "sales_channel" },
    );
    expect(link.tableName).toBe(getLinkTableName(link));
    expect(link.tableName).toContain("product");
    expect(link.tableName).toContain("sales_channel");
  });
});

describe("@zay/db LinkRegistry", () => {
  it("detects duplicate registrations and ambiguous links between the same modules", () => {
    const registry = new LinkRegistry();
    const link1 = defineLink(
      { module: "product", entity: "product" },
      { module: "sales_channel", entity: "sales_channel" },
    );
    registry.register(link1);

    expect(() => registry.register(link1)).toThrow(DuplicateLinkRegistrationError);

    const link2 = defineLink(
      { module: "catalog", entity: "product" },
      { module: "sales_channel", entity: "sales_channel" },
      { tableName: "link_catalog_product_sales_channel" },
    );
    registry.register(link2);

    expect(() => registry.findLinkBetween("product", "sales_channel")).toThrow(AmbiguousLinkError);
  });
});

describe("@zay/db RemoteQueryEngine filters, sorting, pagination, and limits", () => {
  const sampleProducts = [
    { id: "prod_1", title: "Essential Cotton Tee", price: 2900, status: "published" },
    { id: "prod_2", title: "Canvas Studio Tote", price: 4200, status: "published" },
    { id: "prod_3", title: "Draft Hoodie", price: 6500, status: "draft" },
  ];

  function createEngine() {
    const registry = new LinkRegistry();
    const adapter: RemoteQueryAdapter = {
      entity: "product",
      async findAll() {
        return sampleProducts;
      },
      async findByIds(ids) {
        return sampleProducts.filter((p) => ids.includes(p.id));
      },
    };
    const engine = new RemoteQueryEngine(registry, {
      maxDepth: 2,
      maxLimit: 10,
      maxLinkBranches: 3,
    });
    engine.registerAdapter(adapter);

    return engine;
  }

  it("applies operators ($gte, $contains, $ne), deterministic sorting, projection, and pagination", async () => {
    const engine = createEngine();
    const result = await engine.graphWithCount({
      entity: "product",
      filters: {
        status: { $ne: "draft" },
        price: { $gte: 2900 },
        title: { $contains: "t" },
      },
      sort: { price: "desc" },
      fields: ["id", "title"],
      pagination: { limit: 1, offset: 0 },
    });

    expect(result.metadata.count).toBe(2);
    expect(result.data).toEqual([{ id: "prod_2", title: "Canvas Studio Tote" }]);
  });

  it("enforces maxLimit and maxDepth with RemoteQueryLimitError", async () => {
    const engine = createEngine();

    await expect(
      engine.graph({
        entity: "product",
        pagination: { limit: 50 },
      }),
    ).rejects.toThrow(RemoteQueryLimitError);

    await expect(
      engine.graph({
        entity: "product",
        links: ["variants.inventory.location"],
      }),
    ).rejects.toThrow(RemoteQueryLimitError);
  });
});
