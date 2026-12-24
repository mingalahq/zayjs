import type { PricingRepository } from "@zay/db/internal";
import type { PriceDTO, PriceListDTO, PriceSetDTO } from "@zay/types";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { PricingService } from "#modules/pricing/pricing-service";

function makePrice(overrides: Partial<PriceDTO> = {}): PriceDTO {
  return {
    id: "prc_1",
    priceSetId: "pset_1",
    priceListId: null,
    currencyCode: "usd",
    amount: 1000,
    minQuantity: null,
    maxQuantity: null,
    rules: null,
    ...overrides,
  };
}

function makePriceSet(id: string, prices: PriceDTO[]): PriceSetDTO {
  return {
    id,
    prices,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function makePriceList(overrides: Partial<PriceListDTO> = {}): PriceListDTO {
  return {
    id: "plist_1",
    title: "Summer Sale",
    description: "",
    type: "sale",
    status: "active",
    startsAt: null,
    endsAt: null,
    rules: null,
    prices: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRepo(overrides: Partial<PricingRepository> = {}): PricingRepository {
  return {
    createPriceSet: vi.fn(),
    findPriceSetsByIds: vi.fn().mockResolvedValue([]),
    replacePriceSetPrices: vi.fn(),
    deletePriceSet: vi.fn(),
    listPriceLists: vi.fn().mockResolvedValue([]),
    findPriceListById: vi.fn().mockResolvedValue(null),
    createPriceList: vi.fn(),
    updatePriceList: vi.fn(),
    addPricesToPriceList: vi.fn(),
    deletePriceList: vi.fn(),
    findActivePriceLists: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe("PricingService", () => {
  it("returns empty array immediately when priceSetIds is empty without querying repo", async () => {
    const repo = makeRepo();
    const service = new PricingService(repo);

    const result = await service.calculatePrices([], { currencyCode: "usd" });

    expect(result.size).toBe(0);
    expect(repo.findPriceSetsByIds).not.toHaveBeenCalled();
    expect(repo.findActivePriceLists).not.toHaveBeenCalled();
  });

  it("matches currency case-insensitively and returns null calculatedAmount when currency is absent", async () => {
    const repo = makeRepo({
      findPriceSetsByIds: vi
        .fn()
        .mockResolvedValue([
          makePriceSet("pset_usd", [makePrice({ currencyCode: "USD", amount: 2500 })]),
          makePriceSet("pset_eur", [
            makePrice({ id: "prc_2", priceSetId: "pset_eur", currencyCode: "eur", amount: 2100 }),
          ]),
        ]),
    });
    const service = new PricingService(repo);

    const result = await service.calculatePrices(["pset_usd", "pset_eur"], { currencyCode: "usd" });

    expect(result.get("pset_usd")).toMatchObject({
      priceSetId: "pset_usd",
      calculatedAmount: 2500,
      originalAmount: 2500,
      priceListId: null,
    });
    expect(result.get("pset_eur")).toMatchObject({
      priceSetId: "pset_eur",
      calculatedAmount: null,
      originalAmount: null,
      priceListId: null,
    });
  });

  it("selects matching quantity tier and falls back to base untiered price outside bounds", async () => {
    const tieredPrices = [
      makePrice({ id: "prc_base", amount: 1000, minQuantity: null, maxQuantity: null }),
      makePrice({ id: "prc_bulk", amount: 800, minQuantity: 5, maxQuantity: 9 }),
      makePrice({ id: "prc_wholesale", amount: 650, minQuantity: 10, maxQuantity: null }),
    ];
    const repo = makeRepo({
      findPriceSetsByIds: vi.fn().mockResolvedValue([makePriceSet("pset_1", tieredPrices)]),
    });
    const service = new PricingService(repo);

    const qty1 = (
      await service.calculatePrices(["pset_1"], { currencyCode: "usd", quantity: 1 })
    ).get("pset_1");
    const qty5 = (
      await service.calculatePrices(["pset_1"], { currencyCode: "usd", quantity: 5 })
    ).get("pset_1");
    const qty12 = (
      await service.calculatePrices(["pset_1"], { currencyCode: "usd", quantity: 12 })
    ).get("pset_1");

    expect(qty1?.calculatedAmount).toBe(1000);
    expect(qty5?.calculatedAmount).toBe(800);
    expect(qty12?.calculatedAmount).toBe(650);
  });

  it("applies active sale price list as discounted while override sets non-discounted price", async () => {
    const salePrice = makePrice({ id: "prc_sale", priceListId: "plist_sale", amount: 750 });
    const overridePrice = makePrice({ id: "prc_ovr", priceListId: "plist_override", amount: 900 });
    const repo = makeRepo({
      findPriceSetsByIds: vi
        .fn()
        .mockResolvedValue([
          makePriceSet("pset_1", [makePrice({ amount: 1000 }), salePrice, overridePrice]),
        ]),
      findActivePriceLists: vi.fn().mockResolvedValue([
        makePriceList({
          id: "plist_sale",
          type: "sale",
          prices: [salePrice],
        }),
      ]),
    });
    const service = new PricingService(repo);

    const saleResult = (await service.calculatePrices(["pset_1"], { currencyCode: "usd" })).get(
      "pset_1",
    );
    expect(saleResult).toMatchObject({
      calculatedAmount: 750,
      originalAmount: 1000,
      priceListId: "plist_sale",
      priceListType: "sale",
    });

    (repo.findActivePriceLists as ReturnType<typeof vi.fn>).mockResolvedValue([
      makePriceList({
        id: "plist_override",
        type: "override",
        prices: [overridePrice],
      }),
    ]);

    const overrideResult = (await service.calculatePrices(["pset_1"], { currencyCode: "usd" })).get(
      "pset_1",
    );
    expect(overrideResult).toMatchObject({
      calculatedAmount: 900,
      originalAmount: 900,
      priceListId: "plist_override",
      priceListType: "override",
    });
  });

  it("picks the lowest amount across multiple active price lists", async () => {
    const priceA = makePrice({ id: "prc_a", priceListId: "plist_a", amount: 850 });
    const priceB = makePrice({ id: "prc_b", priceListId: "plist_b", amount: 600 });
    const repo = makeRepo({
      findPriceSetsByIds: vi
        .fn()
        .mockResolvedValue([makePriceSet("pset_1", [makePrice({ amount: 1000 }), priceA, priceB])]),
      findActivePriceLists: vi.fn().mockResolvedValue([
        makePriceList({
          id: "plist_a",
          type: "sale",
          prices: [priceA],
        }),
        makePriceList({
          id: "plist_b",
          type: "sale",
          prices: [priceB],
        }),
      ]),
    });
    const service = new PricingService(repo);

    const result = (await service.calculatePrices(["pset_1"], { currencyCode: "usd" })).get(
      "pset_1",
    );
    expect(result?.calculatedAmount).toBe(600);
    expect(result?.priceListId).toBe("plist_b");
  });
});

describe("PricingService date window updates", () => {
  const stored = makePriceList({
    startsAt: "2026-02-01T00:00:00.000Z",
    endsAt: "2026-03-01T00:00:00.000Z",
  });

  it("rejects a single changed date that inverts the stored window", async () => {
    const updatePriceList = vi.fn();
    const service = new PricingService(
      makeRepo({ findPriceListById: vi.fn().mockResolvedValue(stored), updatePriceList }),
    );

    await expect(
      service.updatePriceList(stored.id, { endsAt: "2026-01-01T00:00:00.000Z" }),
    ).rejects.toThrow(ZodError);
    await expect(
      service.updatePriceList(stored.id, { startsAt: "2026-04-01T00:00:00.000Z" }),
    ).rejects.toThrow(ZodError);
    expect(updatePriceList).not.toHaveBeenCalled();
  });

  it("allows clearing a date and editing other fields of an already inverted record", async () => {
    const inverted = { ...stored, endsAt: "2026-01-01T00:00:00.000Z" };
    const updatePriceList = vi.fn().mockResolvedValue(inverted);
    const service = new PricingService(
      makeRepo({ findPriceListById: vi.fn().mockResolvedValue(inverted), updatePriceList }),
    );

    await service.updatePriceList(inverted.id, { endsAt: null });
    await service.updatePriceList(inverted.id, { status: "draft" });
    expect(updatePriceList).toHaveBeenCalledTimes(2);
  });
});
