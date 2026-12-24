import { describe, expect, it } from "vitest";
import { buildLinkTree, DEFAULT_REMOTE_QUERY_LIMITS, measureLinkTree } from "../../src/internal.js";

describe("buildLinkTree", () => {
  it("returns an empty tree when no links are requested", () => {
    expect(buildLinkTree().size).toBe(0);
    expect(buildLinkTree([]).size).toBe(0);
  });

  it("nests dot-path links and ignores empty segments", () => {
    const tree = buildLinkTree(["variants.price_set", "  .variants..inventory. "]);

    expect([...tree.keys()]).toEqual(["variants"]);
    const variants = tree.get("variants");
    expect(variants).toBeDefined();
    expect([...(variants?.children.keys() ?? [])].sort()).toEqual(["inventory", "price_set"]);
    expect(variants?.children.get("inventory")?.children.size).toBe(0);
  });

  it("merges repeated paths into one node with accumulated configuration", () => {
    const tree = buildLinkTree([
      { path: "variants", filters: { status: "published" }, fields: ["id", "sku"] },
      {
        path: "variants",
        filters: { status: "draft" },
        sort: { sku: "asc" },
        pagination: { limit: 5 },
        fields: ["price"],
      },
    ]);

    const node = tree.get("variants");
    expect(node?.filters).toEqual({ status: "draft" });
    expect(node?.sort).toEqual({ sku: "asc" });
    expect(node?.pagination).toEqual({ limit: 5 });
    expect(node?.fields).toEqual(["id", "sku", "price"]);
  });

  it("creates sibling branches for unrelated links", () => {
    const tree = buildLinkTree(["sales_channels", "variants", "variants.prices"]);

    expect([...tree.keys()].sort()).toEqual(["sales_channels", "variants"]);
    expect(tree.get("sales_channels")?.children.size).toBe(0);
    expect(tree.get("variants")?.children.has("prices")).toBe(true);
  });
});

describe("measureLinkTree", () => {
  it("reports zero depth and branches for an empty tree", () => {
    expect(measureLinkTree(new Map())).toEqual({ maxDepth: 0, totalBranches: 0 });
  });

  it("counts nested depth and every branch", () => {
    const tree = buildLinkTree([
      "variants.prices",
      "variants.inventory.location",
      "sales_channels",
    ]);

    expect(measureLinkTree(tree)).toEqual({ maxDepth: 3, totalBranches: 5 });
  });

  it("exposes conservative default limits", () => {
    expect(DEFAULT_REMOTE_QUERY_LIMITS).toEqual({
      maxDepth: 5,
      maxLimit: 200,
      maxLinkBranches: 15,
      maxLinkedRecords: 10_000,
    });
  });
});
