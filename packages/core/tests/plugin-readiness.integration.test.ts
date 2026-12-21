import { definePlugin, type NotificationProvider, type PaymentProvider } from "@zay/types";
import { describe, expect, it, vi } from "vitest";
import { createTestZayKernel } from "./helpers/test-db.js";

describe("Zero-touch plugin readiness primitives", () => {
  it("routes notifications by channel (email vs sms) with automatic default fallback", async () => {
    const emailSpy = vi.fn(async () => ({
      messageId: "mail_1",
      channel: "email",
      delivered: true,
    }));
    const smsSpy = vi.fn(async () => ({
      messageId: "sms_1",
      channel: "sms",
      delivered: true,
    }));

    const emailProvider: NotificationProvider = {
      id: "resend",
      channels: ["email"],
      send: emailSpy,
    };
    const smsProvider: NotificationProvider = {
      id: "smspoh",
      channels: ["sms"],
      send: smsSpy,
    };

    const kernel = await createTestZayKernel(
      {
        plugins: [
          definePlugin({
            name: "multi-channel-notify",
            version: "1.0.0",
            setup(ctx) {
              ctx.providers.register("notification", emailProvider);
              ctx.providers.register("notification", smsProvider);
            },
          }),
        ],
      },
      { silentNotifications: true },
    );

    expect(kernel.providers.getNotificationByChannel("email").id).toBe("resend");
    expect(kernel.providers.getNotificationByChannel("sms").id).toBe("smspoh");
    // Unregistered channel falls back cleanly to default ("console")
    expect(kernel.providers.getNotificationByChannel("push").id).toBe("console");

    await kernel.providers.getNotificationByChannel("sms").send({
      channel: "sms",
      to: "+959123456789",
      template: "order.placed",
    });
    expect(smsSpy).toHaveBeenCalledTimes(1);
    expect(emailSpy).not.toHaveBeenCalled();

    await kernel.shutdown();
  });

  it("auto-indexes products to SearchProvider and serves GET /store/search", async () => {
    const kernel = await createTestZayKernel({}, { silentNotifications: true });

    const product = await kernel.modules.product.create({
      title: "Shan Highland Coffee",
      handle: "shan-highland-coffee",
      description: "Single-origin washed arabica",
      status: "published",
      variants: [
        { title: "250g", sku: "SHC-250", prices: [{ currencyCode: "mmk", amount: 15000 }] },
      ],
    });
    await kernel.events.emit("product.created", {
      productId: product.id,
      handle: product.handle,
    });

    const searchRes = await kernel.app.request("/store/search?q=arabica");
    expect(searchRes.status).toBe(200);
    const { data: body } = (await searchRes.json()) as {
      data: {
        provider: string;
        count: number;
        hits: Array<{ title: string }>;
      };
    };
    expect(body.provider).toBe("basic-search");
    expect(body.count).toBe(1);
    expect(body.hits[0]?.title).toBe("Shan Highland Coffee");

    await kernel.shutdown();
  });

  it("lists registered payment providers, initiates payment sessions, and exposes public pluginConfig", async () => {
    const mockStripe: PaymentProvider = {
      id: "stripe",
      displayName: "Credit / Debit Card (Stripe)",
      async initiateSession(input) {
        return {
          sessionId: `pi_${input.cartId}`,
          providerId: "stripe",
          status: "pending",
          data: { clientSecret: `pi_${input.cartId}_secret_test` },
        };
      },
      async authorize(input) {
        return {
          transactionId: `pi_${input.referenceId}`,
          status: "authorized",
          amount: input.amount,
          currencyCode: input.currencyCode,
        };
      },
      async capture(transactionId, amount = 0) {
        return { transactionId, status: "captured", amount, currencyCode: "usd" };
      },
      async refund(transactionId, amount) {
        return { transactionId, status: "refunded", amount, currencyCode: "usd" };
      },
      async cancel(transactionId) {
        return { transactionId, status: "canceled", amount: 0, currencyCode: "usd" };
      },
      async getStatus() {
        return "authorized";
      },
    };

    const kernel = await createTestZayKernel(
      {
        plugins: [
          definePlugin({
            name: "stripe-and-analytics",
            version: "1.0.0",
            setup(ctx) {
              ctx.providers.register("payment", mockStripe);
              ctx.registerPublicConfig("stripe", { publishableKey: "pk_test_123" });
              ctx.registerPublicConfig("analytics", { ga4MeasurementId: "G-TEST999" });
            },
          }),
        ],
      },
      { silentNotifications: true },
    );

    // 1. Public plugin config in GET /store/store
    const storeRes = await kernel.app.request("/store/store");
    expect(storeRes.status).toBe(200);
    const { data: storeBody } = (await storeRes.json()) as {
      data: { store: { pluginConfig: Record<string, Record<string, unknown>> } };
    };
    expect(storeBody.store.pluginConfig.stripe?.publishableKey).toBe("pk_test_123");
    expect(storeBody.store.pluginConfig.analytics?.ga4MeasurementId).toBe("G-TEST999");

    // 2. Payment providers list in GET /store/payment-providers
    const providersRes = await kernel.app.request("/store/payment-providers");
    expect(providersRes.status).toBe(200);
    const { data: providersBody } = (await providersRes.json()) as {
      data: {
        payment_providers: Array<{ id: string; displayName: string; isDefault: boolean }>;
      };
    };
    expect(providersBody.payment_providers.map((p) => p.id)).toContain("stripe");
    expect(providersBody.payment_providers.map((p) => p.id)).toContain("manual");

    // 3. Initiate Stripe payment session on a cart
    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      paymentProviderIds: ["manual", "stripe"],
      countries: [{ iso2: "us", name: "United States" }],
    });
    const cart = await kernel.modules.cart.create({ regionId: region.id });

    const sessionRes = await kernel.app.request(`/store/carts/${cart.id}/payment-sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: "stripe" }),
    });
    expect(sessionRes.status).toBe(201);
    const { data: sessionBody } = (await sessionRes.json()) as {
      data: {
        payment_session: {
          providerId: string;
          data: { clientSecret: string };
        };
      };
    };
    expect(sessionBody.payment_session.providerId).toBe("stripe");
    expect(sessionBody.payment_session.data.clientSecret).toBe(`pi_${cart.id}_secret_test`);

    await kernel.shutdown();
  });
});
