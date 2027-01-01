import type { OrderDTO } from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { handleKernelError } from "#http/utils";
import { createOrderAdvancedRouter } from "#modules/order/returns-exchanges-routes";
import { OrderService } from "#modules/order/order-service";
import type { ZayHonoEnv } from "#rbac/middleware";

function makeOrder(overrides: Partial<OrderDTO> = {}): OrderDTO {
  return {
    id: "ord_1",
    displayId: 1,
    email: "su.su@example.com",
    customerId: null,
    regionId: "reg_1",
    salesChannelId: null,
    currencyCode: "mmk",
    status: "pending",
    paymentStatus: "captured",
    fulfillmentStatus: "fulfilled",
    items: [
      {
        id: "oi_1",
        orderId: "ord_1",
        productId: "prod_1",
        variantId: "var_1",
        title: "Canvas Studio Tote",
        variantTitle: "Natural / One Size",
        sku: "ZAY-TOTE-NAT-OS",
        quantity: 4,
        fulfilledQuantity: 4,
        returnedQuantity: 0,
        unitPrice: 68_000,
        subtotal: 272_000,
      },
    ],
    shippingAddress: null,
    billingAddress: null,
    subtotal: 272_000,
    discountTotal: 0,
    shippingTotal: 0,
    taxTotal: 0,
    total: 272_000,
    returns: [],
    metadata: null,
    createdAt: "2026-12-09T00:00:00.000Z",
    updatedAt: "2026-12-09T00:00:00.000Z",
    ...overrides,
  };
}

describe("OrderService.createReturn quantity guards", () => {
  it("rejects returning more units than fulfilled across cumulative returns", async () => {
    const order = makeOrder({
      returns: [
        {
          id: "ret_existing",
          orderId: "ord_1",
          status: "requested",
          items: [{ orderItemId: "oi_1", quantity: 3 }],
          refundAmount: 204_000,
          reason: "Size swap",
          createdAt: "2026-12-10T00:00:00.000Z",
        },
      ],
    });
    const repo = {
      findById: vi.fn().mockResolvedValue(order),
      createReturn: vi.fn(),
      addEvent: vi.fn().mockResolvedValue({}),
    };
    const service = new OrderService(repo as never);

    await expect(
      service.createReturn("ord_1", { items: [{ orderItemId: "oi_1", quantity: 2 }] }),
    ).rejects.toThrow(/only 1 fulfilled unit\(s\) remain returnable/i);
    expect(repo.createReturn).not.toHaveBeenCalled();
  });

  it("ignores canceled returns when computing returnable quantity", async () => {
    const order = makeOrder({
      returns: [
        {
          id: "ret_canceled",
          orderId: "ord_1",
          status: "canceled",
          items: [{ orderItemId: "oi_1", quantity: 4 }],
          refundAmount: 272_000,
          reason: null,
          createdAt: "2026-12-10T00:00:00.000Z",
        },
      ],
    });
    const createdReturn = {
      id: "ret_new",
      orderId: "ord_1",
      status: "requested" as const,
      items: [{ orderItemId: "oi_1", quantity: 2 }],
      refundAmount: 136_000,
      reason: "Changed mind",
      createdAt: "2026-12-11T00:00:00.000Z",
    };
    const repo = {
      findById: vi.fn().mockResolvedValue(order),
      createReturn: vi.fn().mockResolvedValue(createdReturn),
      addEvent: vi.fn().mockResolvedValue({}),
    };
    const service = new OrderService(repo as never);

    const res = await service.createReturn("ord_1", {
      items: [{ orderItemId: "oi_1", quantity: 2 }],
      reason: "Changed mind",
    });
    expect(res.id).toBe("ret_new");
    expect(repo.createReturn).toHaveBeenCalledWith("ord_1", {
      items: [{ orderItemId: "oi_1", quantity: 2 }],
      refundAmount: 136_000,
      reason: "Changed mind",
      requireFulfilled: true,
    });
  });
});

describe("Return receive & cancel route safety", () => {
  function buildApp(order: OrderDTO) {
    const restockLevel = vi.fn().mockResolvedValue({});
    const markReturnReceived = vi.fn().mockResolvedValue({
      ...order.returns[0],
      status: "received",
    });
    const cancelReturn = vi.fn().mockResolvedValue(true);

    const app = new Hono<ZayHonoEnv>();
    app.onError(handleKernelError);
    app.use("*", async (c, next) => {
      c.set("principal", { id: "adm_1", email: "admin@zay.local", roles: ["super_admin"] });
      c.set("authUser", { id: "adm_1", email: "admin@zay.local" });
      await next();
    });

    const router = createOrderAdvancedRouter({
      orderLifecycleRepo: { markReturnReceived } as never,
      orderService: {
        retrieve: vi.fn().mockResolvedValue(order),
        addEvent: vi.fn().mockResolvedValue({}),
        cancelReturn,
      } as never,
      inventoryService: { restockLevel } as never,
      linkRegistry: {
        findLinkedIds: vi.fn().mockResolvedValue({
          map: new Map([["var_1", ["inv_1"]]]),
        }),
      } as never,
      events: { emit: vi.fn() } as never,
      workflows: {} as never,
      coreWorkflows: {} as never,
      rbac: { hasPermission: () => true } as never,
    });
    app.route("/admin/orders", router);

    return { app, restockLevel, markReturnReceived, cancelReturn };
  }

  it("blocks receiving an already-received return with 409 CONFLICT (prevents double-restock)", async () => {
    const order = makeOrder({
      returns: [
        {
          id: "ret_1",
          orderId: "ord_1",
          status: "received",
          items: [{ orderItemId: "oi_1", quantity: 1 }],
          refundAmount: 68_000,
          reason: "Returned",
          createdAt: "2026-12-11T00:00:00.000Z",
        },
      ],
    });
    const { app, restockLevel, markReturnReceived } = buildApp(order);
    const res = await app.request("/admin/orders/ord_1/returns/ret_1/receive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ restock: true, locationId: "sloc_1" }),
    });

    expect(res.status).toBe(409);
    expect(restockLevel).not.toHaveBeenCalled();
    expect(markReturnReceived).not.toHaveBeenCalled();
  });

  it("requires locationId when restock is true and restocks inventory when provided", async () => {
    const order = makeOrder({
      returns: [
        {
          id: "ret_1",
          orderId: "ord_1",
          status: "requested",
          items: [{ orderItemId: "oi_1", quantity: 2 }],
          refundAmount: 136_000,
          reason: "Wrong size",
          createdAt: "2026-12-11T00:00:00.000Z",
        },
      ],
    });
    const { app, restockLevel } = buildApp(order);

    const missingLocRes = await app.request("/admin/orders/ord_1/returns/ret_1/receive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ restock: true }),
    });
    expect(missingLocRes.status).toBe(400);
    expect(restockLevel).not.toHaveBeenCalled();

    const okRes = await app.request("/admin/orders/ord_1/returns/ret_1/receive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ restock: true, locationId: "sloc_main" }),
    });
    expect(okRes.status).toBe(200);
    expect(restockLevel).toHaveBeenCalledWith("inv_1", "sloc_main", 2);
  });

  it("cancels a requested return and rejects canceling a received return", async () => {
    const requestedOrder = makeOrder({
      returns: [
        {
          id: "ret_req",
          orderId: "ord_1",
          status: "requested",
          items: [{ orderItemId: "oi_1", quantity: 1 }],
          refundAmount: 68_000,
          reason: null,
          createdAt: "2026-12-11T00:00:00.000Z",
        },
      ],
    });
    const { app: reqApp, cancelReturn } = buildApp(requestedOrder);
    const cancelRes = await reqApp.request("/admin/orders/ord_1/returns/ret_req/cancel", {
      method: "POST",
    });
    expect(cancelRes.status).toBe(200);
    expect(cancelReturn).toHaveBeenCalledWith("ord_1", "ret_req", "admin@zay.local");

    const receivedOrder = makeOrder({
      returns: [
        {
          id: "ret_done",
          orderId: "ord_1",
          status: "received",
          items: [{ orderItemId: "oi_1", quantity: 1 }],
          refundAmount: 68_000,
          reason: null,
          createdAt: "2026-12-11T00:00:00.000Z",
        },
      ],
    });
    const { app: doneApp } = buildApp(receivedOrder);
    const blockedRes = await doneApp.request("/admin/orders/ord_1/returns/ret_done/cancel", {
      method: "POST",
    });
    expect(blockedRes.status).toBe(409);
  });
});
