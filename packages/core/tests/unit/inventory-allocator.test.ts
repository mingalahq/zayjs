import { InsufficientInventoryError, type LinkRegistry } from "@zay/db/internal";
import { describe, expect, it, vi } from "vitest";
import {
  buildAtomicAllocationRequests,
  resolvePrioritizedLocationIds,
} from "#modules/inventory/allocator";
import type { ProductService } from "#modules/product/product-service";
import type { StockLocationService } from "#modules/stock-location/stock-location-service";

describe("inventory allocator", () => {
  describe("resolvePrioritizedLocationIds", () => {
    it("orders sales-channel linked locations by priority ascending with deterministic tie-breaker", async () => {
      const linkRegistry = {
        findLinkedRecords: vi.fn().mockResolvedValue({
          recordsBySource: new Map([
            [
              "sc_1",
              [
                {
                  leftId: "sc_1",
                  rightId: "loc_b",
                  metadata: { priority: 2 },
                  createdAt: new Date("2026-01-01T00:00:00Z"),
                },
                {
                  leftId: "sc_1",
                  rightId: "loc_a",
                  metadata: { priority: 1 },
                  createdAt: new Date("2026-01-02T00:00:00Z"),
                },
                {
                  leftId: "sc_1",
                  rightId: "loc_c",
                  metadata: { priority: 2 },
                  createdAt: new Date("2026-01-03T00:00:00Z"),
                },
              ],
            ],
          ]),
        }),
      } as unknown as LinkRegistry;

      const stockLocationService = {
        list: vi
          .fn()
          .mockResolvedValue([{ id: "loc_a" }, { id: "loc_b" }, { id: "loc_c" }, { id: "loc_d" }]),
      } as unknown as StockLocationService;

      const ids = await resolvePrioritizedLocationIds({
        salesChannelId: "sc_1",
        linkRegistry,
        stockLocationService,
      });

      // loc_a (priority 1), then loc_b & loc_c (priority 2 sorted by createdAt)
      expect(ids).toEqual(["loc_a", "loc_b", "loc_c"]);
    });

    it("falls back to all stock locations when salesChannelId is absent", async () => {
      const linkRegistry = {
        findLinkedRecords: vi.fn(),
      } as unknown as LinkRegistry;
      const stockLocationService = {
        list: vi.fn().mockResolvedValue([{ id: "loc_1" }, { id: "loc_2" }]),
      } as unknown as StockLocationService;

      const ids = await resolvePrioritizedLocationIds({
        linkRegistry,
        stockLocationService,
      });

      expect(ids).toEqual(["loc_1", "loc_2"]);
      expect(linkRegistry.findLinkedRecords).not.toHaveBeenCalled();
    });
  });

  describe("buildAtomicAllocationRequests", () => {
    it("builds requests with explicitLocationId prioritized first and skips zero-qty or unmanaged items", async () => {
      const linkRegistry = {
        findLinkedIds: vi.fn().mockResolvedValue({
          map: new Map<string, string[]>([
            ["var_1", ["inv_1"]],
            ["var_2", []],
          ]),
        }),
      } as unknown as LinkRegistry;
      const productService = {
        findVariantsByIds: vi.fn().mockResolvedValue([
          { id: "var_1", manageInventory: true, allowBackorder: false },
          { id: "var_2", manageInventory: false, allowBackorder: false },
        ]),
      } as unknown as ProductService;

      const requests = await buildAtomicAllocationRequests({
        items: [
          { variantId: "var_1", lineItemId: "li_1", quantity: 2 },
          { variantId: "var_2", lineItemId: "li_2", quantity: 1 },
          { variantId: "var_3", lineItemId: "li_3", quantity: 0 },
        ],
        orderedLocationIds: ["loc_1", "loc_2"],
        explicitLocationId: "loc_2",
        linkRegistry,
        productService,
        description: "cart:cart_1",
      });

      expect(requests).toEqual([
        {
          inventoryItemId: "inv_1",
          lineItemId: "li_1",
          quantity: 2,
          candidateLocationIds: ["loc_2", "loc_1"],
          allowBackorder: false,
          description: "cart:cart_1",
        },
      ]);
    });

    it("rejects managed variants that have no linked inventory item or no candidate locations", async () => {
      const linkRegistry = {
        findLinkedIds: vi.fn().mockResolvedValue({
          map: new Map<string, string[]>([["var_unlinked", []]]),
        }),
      } as unknown as LinkRegistry;
      const productService = {
        findVariantsByIds: vi
          .fn()
          .mockResolvedValue([
            { id: "var_unlinked", manageInventory: true, allowBackorder: false },
          ]),
      } as unknown as ProductService;

      await expect(
        buildAtomicAllocationRequests({
          items: [{ variantId: "var_unlinked", lineItemId: "li_1", quantity: 1 }],
          orderedLocationIds: ["loc_1"],
          linkRegistry,
          productService,
        }),
      ).rejects.toBeInstanceOf(InsufficientInventoryError);
    });
  });
});
