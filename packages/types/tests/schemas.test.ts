import { describe, expect, it } from "vitest";
import {
  applyCartPromoSchema,
  createCampaignSchema,
  createPriceListSchema,
  createProductSchema,
  createPromotionSchema,
  createReturnReasonSchema,
  createShippingOptionSchema,
  createWebhookSchema,
  defineConfig,
  definePlugin,
  moduleManifestSchema,
  priceInputSchema,
  replaceVariantPricesSchema,
  ZAY_ERROR_CODES,
} from "../src/index.js";

describe("@zay/types error codes", () => {
  it("exposes canonical HTTP, domain, and idempotency error codes", () => {
    expect(ZAY_ERROR_CODES.VALIDATION_ERROR).toBe("VALIDATION_ERROR");
    expect(ZAY_ERROR_CODES.IDEMPOTENCY_CONFLICT).toBe("IDEMPOTENCY_CONFLICT");
    expect(ZAY_ERROR_CODES.IDEMPOTENCY_KEY_MISMATCH).toBe("IDEMPOTENCY_KEY_MISMATCH");
    expect(ZAY_ERROR_CODES.IDEMPOTENCY_IN_PROGRESS).toBe("IDEMPOTENCY_IN_PROGRESS");
    expect(ZAY_ERROR_CODES.INTERNAL_SERVER_ERROR).toBe("INTERNAL_SERVER_ERROR");
    expect(ZAY_ERROR_CODES.CART_NOT_FOUND).toBe("CART_NOT_FOUND");
    expect(ZAY_ERROR_CODES.PAYLOAD_TOO_LARGE).toBe("PAYLOAD_TOO_LARGE");
  });
});

describe("@zay/types currency price validation", () => {
  it("normalizes currency codes to lowercase and accepts non-negative integer minor units", () => {
    for (const amount of [0, 1000, 2999, 45000]) {
      const parsed = priceInputSchema.parse({ currencyCode: "USD", amount });
      expect(parsed.currencyCode).toBe("usd");
      expect(parsed.amount).toBe(amount);
    }

    expect(priceInputSchema.safeParse({ currencyCode: "mmk", amount: 45000 }).success).toBe(true);
    expect(priceInputSchema.safeParse({ currencyCode: "sgd", amount: 3500 }).success).toBe(true);
  });

  it("rejects non-integer, negative, or invalid-length currency price inputs", () => {
    expect(priceInputSchema.safeParse({ currencyCode: "usd", amount: 10.5 }).success).toBe(false);
    expect(priceInputSchema.safeParse({ currencyCode: "usd", amount: -10 }).success).toBe(false);
    expect(priceInputSchema.safeParse({ currencyCode: "us", amount: 1000 }).success).toBe(false);
  });

  it("validates replaceVariantPricesSchema and createPriceListSchema", () => {
    expect(
      replaceVariantPricesSchema.safeParse({
        prices: [
          { currencyCode: "usd", amount: 2999 },
          { currencyCode: "mmk", amount: 45000 },
        ],
      }).success,
    ).toBe(true);

    expect(
      createPriceListSchema.safeParse({
        title: "Holiday Sale",
        prices: [{ priceSetId: "pset_1", currencyCode: "usd", amount: 1999 }],
      }).success,
    ).toBe(true);
  });
});

describe("@zay/types module, plugin, and product contracts", () => {
  it("validates a well-formed module manifest and rejects invalid table prefixes", () => {
    const valid = moduleManifestSchema.safeParse({
      name: "loyalty",
      version: "0.1.0",
      distribution: "private",
      compatibility: { core: ">=0.1.0 <1.0.0", sdk: "^0.1.0" },
      tablePrefix: "mod_loyalty_",
    });
    expect(valid.success).toBe(true);

    const invalidPrefix = moduleManifestSchema.safeParse({
      name: "loyalty",
      version: "0.1.0",
      distribution: "private",
      compatibility: { core: ">=0.1.0 <1.0.0", sdk: "^0.1.0" },
      tablePrefix: "loyalty",
    });
    expect(invalidPrefix.success).toBe(false);
  });

  it("returns identity objects from definePlugin and defineConfig", () => {
    const plugin = definePlugin({
      name: "@acme/storage-s3",
      version: "0.1.0",
      setup() {},
    });
    expect(plugin.name).toBe("@acme/storage-s3");

    const cfg = defineConfig({ modules: [{ resolve: "./src/modules/loyalty" }] });
    expect(cfg.modules).toHaveLength(1);

    expect(() =>
      definePlugin({
        name: "   ",
        version: "0.1.0",
        setup() {},
      }),
    ).toThrow();
    expect(() =>
      definePlugin({
        name: "@acme/storage-s3",
        version: "   ",
        setup() {},
      }),
    ).toThrow();
  });

  it("defaults product status to draft in createProductSchema and enforces lowercase handles", () => {
    const parsed = createProductSchema.parse({ title: "Essential Tee" });
    expect(parsed.status).toBe("draft");
    expect(createProductSchema.safeParse({ title: "Tee", handle: "Upper-Case" }).success).toBe(
      false,
    );
    expect(createProductSchema.safeParse({ title: "Tee", handle: "မြန်မာ့-လက်ဖက်" }).success).toBe(
      true,
    );
  });

  it("enforces HTTP(S) webhook URLs, promotion bounds, campaign dates, and min/max ranges", () => {
    expect(
      createWebhookSchema.safeParse({
        url: "javascript:alert(1)",
        events: ["order.placed"],
      }).success,
    ).toBe(false);
    expect(
      createWebhookSchema.safeParse({
        url: "https://hooks.example.com/zay",
        events: ["order.placed"],
      }).success,
    ).toBe(true);

    expect(
      createPromotionSchema.safeParse({
        code: "   ",
        valueType: "percentage",
        value: 10,
      }).success,
    ).toBe(false);
    expect(
      createPromotionSchema.safeParse({
        code: "SAVE500",
        valueType: "percentage",
        value: 101,
      }).success,
    ).toBe(false);
    expect(applyCartPromoSchema.safeParse({ code: "  " }).success).toBe(false);

    expect(
      createCampaignSchema.safeParse({
        name: "Launch",
        campaignIdentifier: "!!!",
      }).success,
    ).toBe(false);
    expect(
      createCampaignSchema.safeParse({
        name: "Launch",
        campaignIdentifier: "launch-2026",
        startsAt: "not-a-date",
      }).success,
    ).toBe(false);
    expect(createReturnReasonSchema.safeParse({ value: "!!!", label: "Damaged" }).success).toBe(
      false,
    );

    expect(
      priceInputSchema.safeParse({
        currencyCode: "usd",
        amount: 1000,
        minQuantity: 10,
        maxQuantity: 5,
      }).success,
    ).toBe(false);
    expect(
      createShippingOptionSchema.safeParse({
        serviceZoneId: "sz_1",
        name: "Standard",
        amount: 500,
        currencyCode: "usd",
        minSubtotal: 5000,
        maxSubtotal: 1000,
      }).success,
    ).toBe(false);
  });
});
