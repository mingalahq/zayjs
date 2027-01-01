import type { MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";
import {
  createStep,
  createWorkflow,
  stepResponse,
  verifyWebhookSignature,
  type ZayHonoEnv,
} from "../src/index.js";
import { createTestDbClient, createTestZayKernel } from "./helpers/test-db.js";

const testAuthMiddleware: MiddlewareHandler<ZayHonoEnv> = async (c, next) => {
  if (!c.get("principal")) {
    const role = c.req.header("x-test-role");

    if (role) {
      c.set("principal", {
        id: `usr_${role}`,
        email: `${role}@zay.test`,
        roles: [role],
      });
    }
  }

  const customerEmail = c.req.header("x-test-customer-email");

  if (customerEmail) {
    c.set("authUser", {
      id: "usr_customer_1",
      email: customerEmail,
      name: "Test Customer",
      role: "customer",
    });
  }

  await next();
};

describe("Enterprise Server (Idempotency, Rate Limiting, Webhooks, Outbox, OpenAPI)", () => {
  it("B1: attaches X-Request-Id, security headers, readiness probe, and enforces rate limiting", async () => {
    const kernel = await createTestZayKernel(
      {
        server: {
          rateLimit: { windowMs: 60_000, maxRequests: 2 },
        },
      },
      { silentNotifications: true, authMiddleware: testAuthMiddleware },
    );

    // Health + readiness + security headers + request ID echo
    const healthRes = await kernel.app.request("/health", {
      headers: { "X-Request-Id": "req_trace_42" },
    });
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("X-Request-Id")).toBe("req_trace_42");
    expect(healthRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(healthRes.headers.get("X-Frame-Options")).toBe("DENY");

    const readyRes = await kernel.app.request("/health/ready");
    expect(readyRes.status).toBe(200);
    const { data: readyBody } = (await readyRes.json()) as {
      data: {
        status: string;
        db: { ok: boolean };
      };
    };
    expect(readyBody.status).toBe("ready");
    expect(readyBody.db.ok).toBe(true);

    // Malformed JSON error envelope includes requestId
    const badJsonRes = await kernel.app.request("/store/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    expect(badJsonRes.status).toBe(400);
    const badJsonBody = (await badJsonRes.json()) as {
      error: { code: string; request_id?: string };
    };
    expect(badJsonBody.error.code).toBe("INVALID_JSON");
    expect(badJsonBody.error.request_id).toMatch(/^req_/);

    // Checkout rate limiting triggers 429 on 3rd call (maxRequests: 2)
    await kernel.app.request("/store/carts/cart_missing/complete", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    await kernel.app.request("/store/carts/cart_missing/complete", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    const limitedRes = await kernel.app.request("/store/carts/cart_missing/complete", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("Retry-After")).toBeTruthy();
    const limitedBody = (await limitedRes.json()) as { error: { code: string } };
    expect(limitedBody.error.code).toBe("RATE_LIMITED");
  });

  it("B2: persists custom RBAC roles across boots, enforces Publishable/Secret API keys, and guarantees Idempotency-Key replays", async () => {
    const sharedDb = await createTestDbClient();
    const kernel1 = await createTestZayKernel(
      { server: { requirePublishableKey: true } },
      {
        silentNotifications: true,
        authMiddleware: testAuthMiddleware,
        dbClient: sharedDb,
      },
    );

    // 1. Create custom role and verify persistence on a brand-new kernel instance
    const roleRes = await kernel1.app.request("/admin/rbac/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        name: "Catalog Auditor",
        description: "Inspect catalog only",
        permissions: ["products:read"],
      }),
    });
    expect(roleRes.status).toBe(201);

    const kernel2 = await createTestZayKernel(
      {},
      { silentNotifications: true, dbClient: sharedDb },
    );
    expect(kernel2.rbac.listRoles().some((r) => r.id === "catalog_auditor")).toBe(true);

    // 2. Secret API key authenticates /admin/* via Bearer sk_zay_*
    const createSecretRes = await kernel1.app.request("/admin/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ title: "ERP Sync", type: "secret" }),
    });
    expect(createSecretRes.status).toBe(201);
    const {
      data: { api_key: secretKey },
    } = (await createSecretRes.json()) as {
      data: { api_key: { id: string; token: string } };
    };
    expect(secretKey.token).toMatch(/^sk_zay_/);

    const metaWithSecret = await kernel1.app.request("/admin/kernel/meta", {
      headers: { Authorization: `Bearer ${secretKey.token}` },
    });
    expect(metaWithSecret.status).toBe(200);

    // Revoke secret key -> 401
    await kernel1.app.request(`/admin/api-keys/${secretKey.id}/revoke`, {
      method: "POST",
      headers: { "x-test-role": "super_admin" },
    });
    const metaAfterRevoke = await kernel1.app.request("/admin/kernel/meta", {
      headers: { Authorization: `Bearer ${secretKey.token}` },
    });
    expect(metaAfterRevoke.status).toBe(401);

    // 3. Publishable API key required + sales channel auto-scoping
    const missingPkRes = await kernel1.app.request("/store/products");
    expect(missingPkRes.status).toBe(401);

    const channelA = await kernel1.modules.salesChannel.create({ name: "Web Store" });
    const channelB = await kernel1.modules.salesChannel.create({ name: "Mobile App" });

    await kernel1.workflows.execute(kernel1.coreWorkflows.createProducts, {
      title: "Web Exclusive Jacket",
      handle: "web-exclusive-jacket",
      status: "published",
      salesChannelIds: [channelA.id],
      variants: [{ title: "M", sku: "WEB-JKT-M", prices: [{ currencyCode: "usd", amount: 8000 }] }],
    });
    await kernel1.workflows.execute(kernel1.coreWorkflows.createProducts, {
      title: "Mobile Exclusive Hat",
      handle: "mobile-exclusive-hat",
      status: "published",
      salesChannelIds: [channelB.id],
      variants: [
        { title: "OS", sku: "MOB-HAT-OS", prices: [{ currencyCode: "usd", amount: 2500 }] },
      ],
    });

    const createPkRes = await kernel1.app.request("/admin/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ title: "Web Storefront Key", type: "publishable" }),
    });
    const {
      data: { api_key: pubKey },
    } = (await createPkRes.json()) as {
      data: { api_key: { id: string; token: string } };
    };

    const linkChRes = await kernel1.app.request(`/admin/api-keys/${pubKey.id}/sales-channels`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ add: [channelA.id] }),
    });
    expect(linkChRes.status).toBe(200);

    const scopedProductsRes = await kernel1.app.request("/store/products", {
      headers: { "x-publishable-api-key": pubKey.token },
    });
    expect(scopedProductsRes.status).toBe(200);
    const { data: scopedBody } = (await scopedProductsRes.json()) as {
      data: { products: Array<{ handle: string }> };
    };
    expect(scopedBody.products.map((p) => p.handle)).toEqual(["web-exclusive-jacket"]);

    // 4. Idempotency-Key replays & payload mismatch protection
    const region = await kernel1.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });
    const cartPayload = JSON.stringify({ regionId: region.id, email: "idem@zay.test" });

    const firstCart = await kernel1.app.request("/store/carts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": pubKey.token,
        "Idempotency-Key": "idem-cart-001",
      },
      body: cartPayload,
    });
    expect(firstCart.status).toBe(201);
    const { data: firstCartBody } = (await firstCart.json()) as {
      data: { cart: { id: string } };
    };

    const replayCart = await kernel1.app.request("/store/carts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": pubKey.token,
        "Idempotency-Key": "idem-cart-001",
      },
      body: cartPayload,
    });
    expect(replayCart.status).toBe(201);
    expect(replayCart.headers.get("X-Idempotency-Replayed")).toBe("true");
    const { data: replayCartBody } = (await replayCart.json()) as {
      data: { cart: { id: string } };
    };
    expect(replayCartBody.cart.id).toBe(firstCartBody.cart.id);

    const mismatchCart = await kernel1.app.request("/store/carts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": pubKey.token,
        "Idempotency-Key": "idem-cart-001",
      },
      body: JSON.stringify({ regionId: region.id, email: "different@zay.test" }),
    });
    expect(mismatchCart.status).toBe(409);
  });

  it("B3 & B4: records workflow ledger, supports full fulfillment lifecycle, order timeline, and expanded store APIs", async () => {
    const kernel = await createTestZayKernel(
      {},
      { silentNotifications: true, authMiddleware: testAuthMiddleware },
    );

    const region = await kernel.modules.region.create({
      name: "US East",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });

    // Collections + public vs internal categories
    await kernel.modules.product.createCollection({ title: "Summer Drop", handle: "summer-drop" });
    await kernel.modules.product.createCategory({
      name: "Footwear",
      handle: "footwear",
      isActive: true,
      isInternal: false,
    });
    await kernel.modules.product.createCategory({
      name: "Internal Drafts",
      handle: "internal-drafts",
      isActive: true,
      isInternal: true,
    });

    const colRes = await kernel.app.request("/store/collections");
    expect(colRes.status).toBe(200);
    expect(((await colRes.json()) as { data: { count: number } }).data.count).toBe(1);

    const catRes = await kernel.app.request("/store/product-categories");
    expect(catRes.status).toBe(200);
    const { data: catBody } = (await catRes.json()) as {
      data: { product_categories: Array<{ handle: string }> };
    };
    expect(catBody.product_categories.map((c) => c.handle)).toEqual(["footwear"]);

    const shipOptRes = await kernel.app.request(`/store/shipping-options?region_id=${region.id}`);
    expect(shipOptRes.status).toBe(200);
    const { data: shipOptBody } = (await shipOptRes.json()) as {
      data: { shipping_options: Array<{ providerId: string; amount: number }> };
    };
    expect(shipOptBody.shipping_options[0]?.providerId).toBe("flat-rate");
    expect(shipOptBody.shipping_options[0]?.amount).toBe(500);

    // Create product & checkout order
    const createdProd = await kernel.workflows.execute(kernel.coreWorkflows.createProducts, {
      title: "Runner Sneaker",
      handle: "runner-sneaker",
      status: "published",
      variants: [
        {
          title: "42",
          sku: "RUN-42",
          manageInventory: false,
          prices: [{ currencyCode: "usd", amount: 9500 }],
        },
      ],
    });
    const variantId = createdProd.output.product.variants[0]!.id;

    const cart = await kernel.modules.cart.create({
      regionId: region.id,
      email: "buyer@zay.test",
    });
    await kernel.modules.cart.addLineItem(cart.id, { variantId, quantity: 2 });

    // Payment session endpoint
    const sessionRes = await kernel.app.request(`/store/carts/${cart.id}/payment-sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: "manual" }),
    });
    expect(sessionRes.status).toBe(201);

    const completeRes = await kernel.app.request(`/store/carts/${cart.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "chk-001" },
      body: JSON.stringify({}),
    });
    expect(completeRes.status).toBe(201);
    const {
      data: { order },
    } = (await completeRes.json()) as {
      data: { order: { id: string; items: Array<{ id: string; quantity: number }> } };
    };
    const itemId = order.items[0]!.id;

    // Store customer order history requires authUser and filters by email
    const unauthOrders = await kernel.app.request("/store/orders");
    expect(unauthOrders.status).toBe(401);

    const custOrders = await kernel.app.request("/store/orders", {
      headers: { "x-test-customer-email": "buyer@zay.test" },
    });
    expect(custOrders.status).toBe(200);
    expect(((await custOrders.json()) as { data: { count: number } }).data.count).toBe(1);

    // Split fulfillment #1: create -> ship -> deliver
    const f1Res = await kernel.app.request(`/admin/orders/${order.id}/fulfillments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ items: [{ orderItemId: itemId, quantity: 1 }] }),
    });
    expect(f1Res.status).toBe(201);
    const {
      data: { fulfillment: f1 },
    } = (await f1Res.json()) as {
      data: { fulfillment: { id: string; status: string; shippedAt: string | null } };
    };
    expect(f1.status).toBe("created");
    expect(f1.shippedAt).toBeNull();

    const shipRes = await kernel.app.request(
      `/admin/orders/${order.id}/fulfillments/${f1.id}/ship`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
        body: JSON.stringify({ trackingNumber: "DHL-998877" }),
      },
    );
    expect(shipRes.status).toBe(200);
    const { data: shipBody } = (await shipRes.json()) as {
      data: {
        fulfillment: { status: string; trackingNumber: string; shippedAt: string | null };
      };
    };
    expect(shipBody.fulfillment.status).toBe("shipped");
    expect(shipBody.fulfillment.trackingNumber).toBe("DHL-998877");
    expect(shipBody.fulfillment.shippedAt).toBeTruthy();

    const deliverRes = await kernel.app.request(
      `/admin/orders/${order.id}/fulfillments/${f1.id}/deliver`,
      {
        method: "POST",
        headers: { "x-test-role": "super_admin" },
      },
    );
    expect(deliverRes.status).toBe(200);
    expect(
      ((await deliverRes.json()) as { data: { fulfillment: { status: string } } }).data.fulfillment
        .status,
    ).toBe("delivered");

    // Split fulfillment #2: create -> cancel -> verify fulfilledQuantity rolls back to 1
    const f2Res = await kernel.app.request(`/admin/orders/${order.id}/fulfillments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ items: [{ orderItemId: itemId, quantity: 1 }] }),
    });
    expect(f2Res.status).toBe(201);
    const {
      data: { fulfillment: f2 },
    } = (await f2Res.json()) as {
      data: { fulfillment: { id: string } };
    };

    const cancelF2Res = await kernel.app.request(
      `/admin/orders/${order.id}/fulfillments/${f2.id}/cancel`,
      {
        method: "POST",
        headers: { "x-test-role": "super_admin" },
      },
    );
    expect(cancelF2Res.status).toBe(200);
    const { data: cancelBody } = (await cancelF2Res.json()) as {
      data: {
        order: { fulfillmentStatus: string; items: Array<{ fulfilledQuantity: number }> };
        fulfillment: { status: string };
      };
    };
    expect(cancelBody.fulfillment.status).toBe("canceled");
    expect(cancelBody.order.items[0]!.fulfilledQuantity).toBe(1);
    expect(cancelBody.order.fulfillmentStatus).toBe("partially_fulfilled");

    // Operator note + order activity timeline
    const noteRes = await kernel.app.request(`/admin/orders/${order.id}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ message: "Customer confirmed delivery address" }),
    });
    expect(noteRes.status).toBe(201);

    const eventsRes = await kernel.app.request(`/admin/orders/${order.id}/events`, {
      headers: { "x-test-role": "super_admin" },
    });
    expect(eventsRes.status).toBe(200);
    const { data: eventsBody } = (await eventsRes.json()) as {
      data: { events: Array<{ type: string }> };
    };
    const eventTypes = eventsBody.events.map((e) => e.type);
    expect(eventTypes).toContain("order.placed");
    expect(eventTypes).toContain("fulfillment.created");
    expect(eventTypes).toContain("fulfillment.shipped");
    expect(eventTypes).toContain("fulfillment.delivered");
    expect(eventTypes).toContain("fulfillment.canceled");
    expect(eventTypes).toContain("order.note");

    // Failing Saga workflow records `compensated` status in workflow execution ledger
    const step1 = createStep(
      "ok-step",
      async () => stepResponse("done", "undo"),
      async () => {},
    );
    const step2 = createStep("boom-step", async () => {
      throw new Error("Simulated downstream failure");
    });
    const failingWf = createWorkflow("failingDemo", async (_input: unknown, helper) => {
      await helper.runStep(step1, null);
      await helper.runStep(step2, null);
    });
    await expect(kernel.workflows.execute(failingWf, {})).rejects.toThrow();

    const execRes = await kernel.app.request("/admin/workflows/executions", {
      headers: { "x-test-role": "super_admin" },
    });
    expect(execRes.status).toBe(200);
    const { data: execBody } = (await execRes.json()) as {
      data: { executions: Array<{ workflowName: string; status: string }> };
    };
    expect(
      execBody.executions.some(
        (e) => e.workflowName === "completeCart" && e.status === "completed",
      ),
    ).toBe(true);
    expect(
      execBody.executions.some(
        (e) => e.workflowName === "failingDemo" && e.status === "compensated",
      ),
    ).toBe(true);
  });

  it("B5: delivers HMAC-SHA256 signed webhooks from durable outbox and serves OpenAPI 3.1 spec", async () => {
    const deliveries: Array<{
      url: string;
      headers: Record<string, string>;
      body: string;
    }> = [];

    const kernel = await createTestZayKernel(
      {},
      {
        silentNotifications: true,
        authMiddleware: testAuthMiddleware,
        webhookFetcher: async (url, init) => {
          deliveries.push({ url, headers: init.headers, body: init.body });
          return { ok: true, status: 200 };
        },
      },
    );

    // Register webhook
    const hookRes = await kernel.app.request("/admin/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        url: "https://hooks.example.test/zay",
        events: ["order.*"],
        description: "Order notifications",
      }),
    });
    expect(hookRes.status).toBe(201);
    const {
      data: { webhook },
    } = (await hookRes.json()) as {
      data: { webhook: { id: string; secret: string; redactedSecret: string } };
    };
    expect(webhook.secret).toMatch(/^whsec_/);

    // List webhooks omits raw secret
    const listHooksRes = await kernel.app.request("/admin/webhooks", {
      headers: { "x-test-role": "super_admin" },
    });
    const { data: listHooksBody } = (await listHooksRes.json()) as {
      data: { webhooks: Array<Record<string, unknown>> };
    };
    expect(listHooksBody.webhooks[0]?.secret).toBeUndefined();
    expect(listHooksBody.webhooks[0]?.redactedSecret).toBe(webhook.redactedSecret);

    // Emit event -> enqueued in outbox -> flush delivers signed payload
    await kernel.events.emit("order.placed", {
      orderId: "ord_sig_1",
      total: 4200,
      currencyCode: "usd",
    });

    const flushRes = await kernel.app.request("/admin/outbox/flush", {
      method: "POST",
      headers: { "x-test-role": "super_admin" },
    });
    expect(flushRes.status).toBe(200);
    const { data: flushBody } = (await flushRes.json()) as {
      data: { delivered: number; failed: number };
    };
    expect(flushBody.delivered).toBeGreaterThanOrEqual(1);
    expect(flushBody.failed).toBe(0);

    expect(deliveries.length).toBe(1);
    const delivery = deliveries[0]!;
    expect(delivery.headers["X-Zay-Event"]).toBe("order.placed");
    const sig = delivery.headers["X-Zay-Signature"]!;
    expect(verifyWebhookSignature(webhook.secret, sig, delivery.body)).toBe(true);
    expect(verifyWebhookSignature(webhook.secret, sig, `${delivery.body}tampered`)).toBe(false);

    // OpenAPI 3.1 spec
    const openApiRes = await kernel.app.request("/openapi.json");
    expect(openApiRes.status).toBe(200);
    const openApiBody = (await openApiRes.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(openApiBody.openapi).toBe("3.1.0");
    expect(openApiBody.paths["/health/ready"]).toBeDefined();
    expect(openApiBody.paths["/admin/webhooks"]).toBeDefined();
    expect(openApiBody.paths["/store/carts/{id}/complete"]).toBeDefined();
  });
});
