import { describe, expect, it, vi } from "vitest";
import { onUnauthorizedSession, queryClient } from "../src/app/query-client";
import { signInSchema } from "../src/features/auth/schemas/auth-schema";
import { createPriceListFormSchema } from "../src/features/price-lists/schemas/price-list-schema";
import { createProductFormSchema } from "../src/features/products/schemas/product-schema";
import { promotionFormSchema } from "../src/features/promotions/schemas/promotion-schema";
import {
  campaignFormSchema,
  createWebhookFormSchema,
} from "../src/features/settings/schemas/settings-schema";
import { ZayApiError } from "../src/shared/api/client";
import { sanitizeRedirectPath } from "../src/shared/lib/redirect";

describe("@zay/admin redirect & session guards", () => {
  it("sanitizes deep-link redirect targets and rejects open-redirect or auth paths", () => {
    expect(sanitizeRedirectPath("/orders/ord_1?tab=events#summary")).toBe(
      "/orders/ord_1?tab=events#summary",
    );
    expect(sanitizeRedirectPath("//evil.example.com")).toBe("/");
    expect(sanitizeRedirectPath("/\\evil.example.com")).toBe("/");
    expect(sanitizeRedirectPath("https://evil.example.com")).toBe("/");
    expect(sanitizeRedirectPath("/login")).toBe("/");
    expect(sanitizeRedirectPath("/invite?token=abc")).toBe("/");
    expect(sanitizeRedirectPath("/reset-password?token=xyz")).toBe("/");
    expect(sanitizeRedirectPath(undefined)).toBe("/");
  });

  it("notifies unauthorized session subscribers on 401 ZayApiError in query cache", async () => {
    const onExpired = vi.fn();
    const unsubscribe = onUnauthorizedSession(onExpired);

    try {
      await queryClient
        .fetchQuery({
          queryKey: ["test-401-expiration"],
          queryFn: async () => {
            throw new ZayApiError({
              status: 401,
              code: "UNAUTHORIZED",
              message: "Session expired",
            });
          },
          retry: false,
        })
        .catch(() => {});

      expect(onExpired).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
      queryClient.removeQueries({ queryKey: ["test-401-expiration"] });
    }
  });
});

describe("@zay/admin form schema alignment", () => {
  it("trims sign-in emails and allows blank unlimited campaign budgetLimit", () => {
    const signIn = signInSchema.parse({
      email: "  admin@store.com  ",
      password: "password123",
    });
    expect(signIn.email).toBe("admin@store.com");

    const unlimitedCampaign = campaignFormSchema.parse({
      name: "Launch",
      campaignIdentifier: "launch-2026",
      budgetType: "usage",
      budgetLimit: "",
    });
    expect(unlimitedCampaign.budgetLimit).toBeUndefined();

    expect(
      campaignFormSchema.safeParse({
        name: "Launch",
        campaignIdentifier: "launch-2026",
        budgetType: "usage",
        budgetLimit: "0",
      }).success,
    ).toBe(false);
  });

  it("enforces HTTP(S) webhook URLs, promotion bounds, price-list date order, and safe thumbnails", () => {
    expect(
      createWebhookFormSchema.safeParse({
        url: "javascript:alert(1)",
        events: ["order.placed"],
      }).success,
    ).toBe(false);
    expect(
      createWebhookFormSchema.safeParse({
        url: "https://hooks.example.com/zay",
        events: ["order.placed"],
      }).success,
    ).toBe(true);

    expect(
      promotionFormSchema.safeParse({
        code: "SAVE200",
        valueType: "percentage",
        value: 150,
        currencyCode: "usd",
        status: "active",
        campaignId: "",
      }).success,
    ).toBe(false);
    expect(
      promotionFormSchema.safeParse({
        code: "SAVE10",
        valueType: "percentage",
        value: 10,
        currencyCode: "usd",
        status: "active",
        campaignId: "",
      }).success,
    ).toBe(true);

    expect(
      createPriceListFormSchema.safeParse({
        title: "Holiday",
        type: "sale",
        status: "active",
        startsAt: "2026-12-20",
        endsAt: "2026-12-10",
      }).success,
    ).toBe(false);

    expect(
      createProductFormSchema.safeParse({
        title: "Tee",
        thumbnail: "javascript:alert(1)",
        status: "draft",
        categoryIds: [],
        salesChannelIds: [],
        variantTitle: "Default",
        prices: {},
      }).success,
    ).toBe(false);
    expect(
      createProductFormSchema.safeParse({
        title: "Tee",
        thumbnail: "/uploads/products/tee.png",
        status: "draft",
        categoryIds: [],
        salesChannelIds: [],
        variantTitle: "Default",
        prices: {},
      }).success,
    ).toBe(true);
  });
});
