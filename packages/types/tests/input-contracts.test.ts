import { describe, expect, it } from "vitest";
import {
  createCampaignSchema,
  createOrderEditSchema,
  createPriceListSchema,
  createPromotionSchema,
  createRoleSchema,
  createServiceZoneSchema,
  orderClaimItemSchema,
  updatePriceListSchema,
  updatePromotionSchema,
  updateRoleSchema,
} from "../src/index.js";

const EARLY = "2026-01-01T00:00:00.000Z";
const LATE = "2026-02-01T00:00:00.000Z";

describe("createOrderEditSchema", () => {
  const accepts = (action: unknown) =>
    createOrderEditSchema.safeParse({ actions: [action] }).success;

  it.each([
    ["item_add without details", { type: "item_add" }],
    ["item_add without a price", { type: "item_add", title: "Gift Wrap" }],
    ["item_add with a blank title", { type: "item_add", title: "  ", unitPrice: 500 }],
    ["item_add with zero quantity", { type: "item_add", title: "Wrap", unitPrice: 5, quantity: 0 }],
    ["item_update without an item", { type: "item_update", quantity: 2 }],
    ["item_update without a quantity", { type: "item_update", orderItemId: "ordi_1" }],
    ["item_remove without an item", { type: "item_remove" }],
    ["an unknown action", { type: "item_swap", orderItemId: "ordi_1" }],
  ])("rejects %s", (_label, action) => {
    expect(accepts(action)).toBe(false);
  });

  it("accepts complete actions and defaults the added quantity to 1", () => {
    const { actions } = createOrderEditSchema.parse({
      actions: [
        { type: "item_add", title: "Gift Wrap", unitPrice: 0 },
        { type: "item_update", orderItemId: "ordi_1", quantity: 0 },
        { type: "item_remove", orderItemId: "ordi_2" },
      ],
    });

    expect(actions[0]).toMatchObject({ quantity: 1, unitPrice: 0 });
    expect(actions).toHaveLength(3);
  });
});

describe("date windows", () => {
  const cases = [
    ["campaign", createCampaignSchema, { name: "Launch", campaignIdentifier: "launch" }],
    ["promotion", createPromotionSchema, { code: "SAVE", valueType: "percentage", value: 5 }],
    ["promotion update", updatePromotionSchema, {}],
    ["price list", createPriceListSchema, { title: "Sale" }],
    ["price list update", updatePriceListSchema, {}],
  ] as const;

  it.each(cases)("%s must not end before it starts", (_label, schema, base) => {
    const result = schema.safeParse({ ...base, startsAt: LATE, endsAt: EARLY });

    expect(result.error?.issues[0]?.path).toEqual(["endsAt"]);
    expect(schema.safeParse({ ...base, startsAt: EARLY, endsAt: LATE }).success).toBe(true);
    expect(schema.safeParse({ ...base, startsAt: EARLY, endsAt: EARLY }).success).toBe(true);
    expect(schema.safeParse({ ...base, startsAt: LATE, endsAt: null }).success).toBe(true);
  });

  it("does not inject defaults into an empty price list update", () => {
    expect(updatePriceListSchema.parse({})).toEqual({});
  });
});

describe("fixed-amount promotions", () => {
  const fixed = { code: "FLAT", valueType: "fixed", value: 500 };

  it("require a currency on create", () => {
    for (const input of [fixed, { ...fixed, currencyCode: null }]) {
      expect(createPromotionSchema.safeParse(input).error?.issues[0]?.path).toEqual([
        "currencyCode",
      ]);
    }

    expect(createPromotionSchema.parse({ ...fixed, currencyCode: "USD" }).currencyCode).toBe("usd");
    expect(
      createPromotionSchema.safeParse({ ...fixed, valueType: "percentage", value: 10 }).success,
    ).toBe(true);
  });

  it("can't clear the currency in the same update that sets a fixed amount", () => {
    expect(
      updatePromotionSchema.safeParse({ valueType: "fixed", currencyCode: null }).success,
    ).toBe(false);
    expect(updatePromotionSchema.safeParse({ currencyCode: null }).success).toBe(true);
  });
});

describe("claim images", () => {
  const accepts = (url: string) =>
    orderClaimItemSchema.safeParse({
      orderItemId: "ordi_1",
      quantity: 1,
      reason: "damaged",
      images: [url],
    }).success;

  it("accepts only http(s) and uploaded media URLs", () => {
    expect(accepts("https://cdn.zay.test/damage.jpg")).toBe(true);
    expect(accepts("/uploads/damage.jpg")).toBe(true);
    expect(accepts("javascript:alert(1)")).toBe(false);
    expect(accepts("data:text/html,hello")).toBe(false);
  });
});

describe("role permissions", () => {
  it.each(["*", "orders:read", "orders:*", "loyalty:points:write"])("accepts %s", (permission) => {
    expect(createRoleSchema.safeParse({ name: "Ops", permissions: [permission] }).success).toBe(
      true,
    );
    expect(updateRoleSchema.safeParse({ permissions: [permission] }).success).toBe(true);
  });

  it.each(["", "nonsense", ":read", "orders:", " *", "orders: read"])(
    "rejects %j",
    (permission) => {
      expect(createRoleSchema.safeParse({ name: "Ops", permissions: [permission] }).success).toBe(
        false,
      );
      expect(updateRoleSchema.safeParse({ permissions: [permission] }).success).toBe(false);
    },
  );
});

describe("service zones", () => {
  const accepts = (zone: unknown) =>
    createServiceZoneSchema.safeParse({ name: "Zone", geoZones: [zone] }).success;

  it("requires a province code only for province zones", () => {
    expect(accepts({ type: "province", countryCode: "us" })).toBe(false);
    expect(accepts({ type: "province", countryCode: "us", provinceCode: " " })).toBe(false);
    expect(accepts({ type: "province", countryCode: "us", provinceCode: "ca" })).toBe(true);
    expect(accepts({ countryCode: "us" })).toBe(true);
  });
});
