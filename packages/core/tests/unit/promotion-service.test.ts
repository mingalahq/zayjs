import type { PromotionRepository } from "@zay/db/internal";
import type { PromotionDTO } from "@zay/types";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { PromotionService } from "#modules/promotion/promotion-service";

function makePromo(overrides: Partial<PromotionDTO> = {}): PromotionDTO {
  return {
    id: "promo_1",
    code: "SAVE10",
    type: "standard",
    valueType: "percentage",
    value: 10,
    currencyCode: null,
    status: "active",
    usageLimit: null,
    usageCount: 0,
    startsAt: null,
    endsAt: null,
    metadata: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRepo(overrides: Partial<PromotionRepository> = {}): PromotionRepository {
  return {
    list: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue(null),
    findByIds: vi.fn().mockResolvedValue([]),
    findByCode: vi.fn().mockResolvedValue(null),
    create: vi.fn(),
    update: vi.fn(),
    incrementUsage: vi.fn().mockResolvedValue(true),
    decrementUsage: vi.fn().mockResolvedValue(undefined),
    softDelete: vi.fn(),
    ...overrides,
  };
}

describe("PromotionService", () => {
  describe("isEligible", () => {
    it("rejects inactive, exhausted, mismatched currency, or out-of-window promotions", () => {
      const service = new PromotionService(makeRepo());
      const now = new Date("2026-06-15T12:00:00.000Z");

      expect(service.isEligible(makePromo({ status: "inactive" }), "usd", now)).toBe(false);
      expect(service.isEligible(makePromo({ usageLimit: 5, usageCount: 5 }), "usd", now)).toBe(
        false,
      );
      expect(service.isEligible(makePromo({ currencyCode: "eur" }), "usd", now)).toBe(false);
      expect(
        service.isEligible(makePromo({ startsAt: "2026-06-20T00:00:00.000Z" }), "usd", now),
      ).toBe(false);
      expect(
        service.isEligible(makePromo({ endsAt: "2026-06-10T00:00:00.000Z" }), "usd", now),
      ).toBe(false);
    });

    it("accepts active promotion matching currency case-insensitively within date bounds", () => {
      const service = new PromotionService(makeRepo());
      const now = new Date("2026-06-15T12:00:00.000Z");

      const promo = makePromo({
        currencyCode: "USD",
        usageLimit: 10,
        usageCount: 9,
        startsAt: "2026-06-01T00:00:00.000Z",
        endsAt: "2026-06-30T00:00:00.000Z",
      });

      expect(service.isEligible(promo, "usd", now)).toBe(true);
    });
  });

  describe("calculateDiscount", () => {
    it("returns zero discount for empty promoCodes or non-positive subtotal", async () => {
      const repo = makeRepo();
      const service = new PromotionService(repo);

      await expect(service.calculateDiscount([], 5000, "usd")).resolves.toMatchObject({
        discountTotal: 0,
        appliedPromotions: [],
      });
      expect(repo.findByCode).not.toHaveBeenCalled();

      await expect(service.calculateDiscount(["SAVE10"], 0, "usd")).resolves.toMatchObject({
        discountTotal: 0,
        appliedPromotions: [],
      });
    });

    it("clamps percentage > 100% and caps fixed discount at remaining subtotal", async () => {
      const repo = makeRepo({
        findByCode: vi.fn().mockImplementation(async (code: string) => {
          if (code === "OVER100") {
            return makePromo({ id: "p1", code: "OVER100", valueType: "percentage", value: 150 });
          }

          if (code === "BIGFIXED") {
            return makePromo({ id: "p2", code: "BIGFIXED", valueType: "fixed", value: 99999 });
          }

          return null;
        }),
      });
      const service = new PromotionService(repo);

      const pct = await service.calculateDiscount(["OVER100"], 1200, "usd");
      expect(pct.discountTotal).toBe(1200);

      const fixed = await service.calculateDiscount(["BIGFIXED"], 1200, "usd");
      expect(fixed.discountTotal).toBe(1200);
    });

    it("stacks eligible promotions sequentially and skips ineligible/missing codes", async () => {
      const repo = makeRepo({
        findByCode: vi.fn().mockImplementation(async (code: string) => {
          if (code === "PCT20") {
            return makePromo({ id: "p1", code: "PCT20", valueType: "percentage", value: 20 });
          }

          if (code === "FLAT100") {
            return makePromo({ id: "p2", code: "FLAT100", valueType: "fixed", value: 100 });
          }

          if (code === "EXPIRED") {
            return makePromo({ id: "p3", code: "EXPIRED", status: "inactive" });
          }

          return null;
        }),
      });
      const service = new PromotionService(repo);

      const result = await service.calculateDiscount(
        ["PCT20", "MISSING", "EXPIRED", "FLAT100"],
        1000,
        "usd",
      );

      // 20% of 1000 = 200 (remaining 800), then fixed 100 -> total 300
      expect(result.discountTotal).toBe(300);
      expect(result.appliedPromotions.map((p) => ({ id: p.id, code: p.code }))).toEqual([
        { id: "p1", code: "PCT20" },
        { id: "p2", code: "FLAT100" },
      ]);
    });
  });
});

describe("PromotionService date window updates", () => {
  const stored = makePromo({
    startsAt: "2026-02-01T00:00:00.000Z",
    endsAt: "2026-03-01T00:00:00.000Z",
  });

  it("rejects a single changed date that inverts the stored window", async () => {
    const update = vi.fn();
    const service = new PromotionService(
      makeRepo({ findById: vi.fn().mockResolvedValue(stored), update }),
    );

    await expect(service.update(stored.id, { endsAt: "2026-01-01T00:00:00.000Z" })).rejects.toThrow(
      ZodError,
    );
    await expect(
      service.update(stored.id, { startsAt: "2026-04-01T00:00:00.000Z" }),
    ).rejects.toThrow(ZodError);
    expect(update).not.toHaveBeenCalled();
  });

  it("allows clearing a date and editing other fields of an already inverted record", async () => {
    const inverted = { ...stored, endsAt: "2026-01-01T00:00:00.000Z" };
    const update = vi.fn().mockResolvedValue(inverted);
    const service = new PromotionService(
      makeRepo({ findById: vi.fn().mockResolvedValue(inverted), update }),
    );

    await service.update(inverted.id, { endsAt: null });
    await service.update(inverted.id, { status: "draft" });
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe("PromotionService discount updates", () => {
  const setup = (stored: PromotionDTO) => {
    const update = vi.fn().mockResolvedValue(stored);
    const service = new PromotionService(
      makeRepo({ findById: vi.fn().mockResolvedValue(stored), update }),
    );

    return { service, update };
  };

  it("reports a value above 100 on a stored percentage promotion as a validation error", async () => {
    const { service, update } = setup(makePromo());

    await expect(service.update("promo_1", { value: 150 })).rejects.toMatchObject({
      name: "ZodError",
      issues: [{ path: ["value"] }],
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("requires a currency when an update leaves a fixed discount without one", async () => {
    const percentage = setup(makePromo());
    await expect(percentage.service.update("promo_1", { valueType: "fixed" })).rejects.toThrow(
      ZodError,
    );
    expect(percentage.update).not.toHaveBeenCalled();

    const fixed = setup(makePromo({ valueType: "fixed", value: 500, currencyCode: "usd" }));
    await expect(fixed.service.update("promo_1", { currencyCode: null })).rejects.toThrow(ZodError);
    expect(fixed.update).not.toHaveBeenCalled();

    await fixed.service.update("promo_1", { value: 600 });
    await fixed.service.update("promo_1", {
      valueType: "percentage",
      value: 10,
      currencyCode: null,
    });
    expect(fixed.update).toHaveBeenCalledTimes(2);
  });

  it("keeps other fields of a legacy fixed promotion without a currency editable", async () => {
    const { service, update } = setup(makePromo({ valueType: "fixed", value: 500 }));

    await service.update("promo_1", { status: "inactive" });
    expect(update).toHaveBeenCalledTimes(1);
    await expect(service.update("promo_1", { value: 600 })).rejects.toThrow(ZodError);
  });
});
