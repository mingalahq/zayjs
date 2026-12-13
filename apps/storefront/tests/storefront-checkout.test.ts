import { describe, expect, it } from "vitest";
import {
  buildCheckoutFingerprint,
  checkoutFormSchema,
  promoCodeFormSchema,
} from "../src/features/checkout/schemas/checkout.schema";
import { storeQueryKeys } from "../src/shared/api/query-keys";

describe("@zay/storefront checkout & query key contracts", () => {
  it("rotates checkout idempotency fingerprint when cart, shipping, address, or payment provider changes", () => {
    const base = {
      cartId: "cart_1",
      updatedAt: "2026-12-13T00:00:00.000Z",
      email: "kyaw@store.com",
      address1: "12 Pyay Rd",
      city: "Yangon",
      countryCode: "mm",
      shippingOptionId: "opt_std",
      paymentProviderId: "manual",
    };

    const sameNormalized = buildCheckoutFingerprint({
      ...base,
      email: "  KYAW@STORE.COM ",
      countryCode: "MM",
    });
    expect(sameNormalized).toBe(buildCheckoutFingerprint(base));

    expect(buildCheckoutFingerprint({ ...base, updatedAt: "2026-12-13T00:01:00.000Z" })).not.toBe(
      buildCheckoutFingerprint(base),
    );
    expect(buildCheckoutFingerprint({ ...base, paymentProviderId: "stripe" })).not.toBe(
      buildCheckoutFingerprint(base),
    );
    expect(buildCheckoutFingerprint({ ...base, shippingOptionId: "opt_express" })).not.toBe(
      buildCheckoutFingerprint(base),
    );
  });

  it("validates checkout and promo schemas strictly", () => {
    expect(
      checkoutFormSchema.safeParse({
        email: "",
        address1: "",
        city: "",
        countryCode: "",
      }).success,
    ).toBe(false);

    expect(
      checkoutFormSchema.safeParse({
        email: "su@store.mm",
        address1: "45 Inya Rd",
        city: "Yangon",
        countryCode: "mm",
      }).success,
    ).toBe(true);

    expect(promoCodeFormSchema.safeParse({ code: " " }).success).toBe(false);
    expect(promoCodeFormSchema.safeParse({ code: "WELCOME10" }).success).toBe(true);
  });

  it("centralizes account, cart, and checkout query keys under the store namespace", () => {
    expect(storeQueryKeys.account.session()).toEqual(["store", "account", "session"]);
    expect(storeQueryKeys.account.orders("usr_1")).toEqual(["store", "account", "orders", "usr_1"]);
    expect(storeQueryKeys.checkout.customer()).toEqual(["store", "checkout", "customer"]);
  });
});
