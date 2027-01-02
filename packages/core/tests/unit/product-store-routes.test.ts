import { describe, expect, it, vi } from "vitest";
import { createProductStoreRouter } from "../../src/modules/product/store-routes.js";

describe("createProductStoreRouter", () => {
  it("forwards collection_id query parameter to productService.listPaginated", async () => {
    const listPaginated = vi.fn().mockResolvedValue({ items: [], count: 0 });
    const router = createProductStoreRouter({
      productService: {
        listPaginated,
      },
      pricingService: {
        findPriceSetsByIds: vi.fn().mockResolvedValue([]),
      },
      regionService: {
        retrieve: vi.fn().mockResolvedValue(null),
      },
      linkRegistry: {
        findLinkedIds: vi.fn().mockResolvedValue({ map: new Map() }),
      },
    } as unknown as Parameters<typeof createProductStoreRouter>[0]);

    const response = await router.request("/?collection_id=pcol_minimal&limit=12&offset=0");

    expect(response.status).toBe(200);
    expect(listPaginated).toHaveBeenCalledWith({
      status: "published",
      collectionId: "pcol_minimal",
      ids: undefined,
      q: undefined,
      limit: 12,
      offset: 0,
    });
  });

  it("omits collectionId when collection_id query parameter is blank", async () => {
    const listPaginated = vi.fn().mockResolvedValue({ items: [], count: 0 });
    const router = createProductStoreRouter({
      productService: {
        listPaginated,
      },
      pricingService: {
        findPriceSetsByIds: vi.fn().mockResolvedValue([]),
      },
      regionService: {
        retrieve: vi.fn().mockResolvedValue(null),
      },
      linkRegistry: {
        findLinkedIds: vi.fn().mockResolvedValue({ map: new Map() }),
      },
    } as unknown as Parameters<typeof createProductStoreRouter>[0]);

    const response = await router.request("/?collection_id=%20%20");

    expect(response.status).toBe(200);
    expect(listPaginated).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "published",
        collectionId: undefined,
      }),
    );
  });
});
