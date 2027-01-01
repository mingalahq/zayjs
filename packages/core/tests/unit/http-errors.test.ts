import {
  CheckConstraintViolationError,
  ConnectionError,
  ForeignKeyViolationError,
  InsufficientInventoryError,
  NotNullViolationError,
  SerializationFailureError,
  UniqueConstraintViolationError,
} from "@zay/db";
import { WorkflowExecutionError, ZAY_ERROR_CODES } from "@zay/types";
import { getUserErrorMessage } from "@zay/utils";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  handleKernelError,
  NotFoundError,
  parseJsonBody,
  parsePagination,
  toWorkflowHttpError,
  UnauthorizedError,
  ValidationError,
  ZayHttpError,
} from "#http/utils";
import { logNonCriticalError, redactLogContext, zayLogger } from "#kernel/logger";
import { createOrderAdminRouter, type OrderAdminRouteDeps } from "#modules/order/admin-routes";
import type { ZayHonoEnv } from "#rbac/middleware";

type ErrorBody = {
  error: { code: string; message: string; details: unknown };
};

function createApp() {
  const app = new Hono();
  app.onError(handleKernelError);

  app.get("/unique", () => {
    throw new UniqueConstraintViolationError("duplicate key value violates unique constraint", {
      constraint: "promotion_code_unique",
      table: "promotion",
    });
  });

  app.get("/foreign-key", () => {
    throw new ForeignKeyViolationError("insert or update violates foreign key constraint", {
      constraint: "product_variant_product_id_fk",
      table: "product_variant",
    });
  });

  app.get("/not-null", () => {
    throw new NotNullViolationError('null value in column "title" violates not-null constraint', {
      table: "product",
    });
  });

  app.get("/check-constraint", () => {
    throw new CheckConstraintViolationError("new row violates check constraint", {
      constraint: "price_amount_non_negative",
      table: "price",
    });
  });

  app.get("/serialization", () => {
    throw new SerializationFailureError("could not serialize access due to concurrent update");
  });

  app.get("/connection", () => {
    throw new ConnectionError("connection terminated unexpectedly");
  });

  app.get("/pagination", (c) => {
    return c.json(parsePagination(c));
  });

  app.get("/inventory", () => {
    throw new InsufficientInventoryError({
      inventoryItemId: "iitem_1",
      locationId: "sloc_1",
      available: 1,
      requested: 3,
    });
  });

  app.get("/http-error", () => {
    throw new ZayHttpError(404, "ITEM_NOT_FOUND", "Item not found.");
  });

  app.get("/crash", () => {
    throw new Error('relation "inventory_item" does not exist');
  });

  return app;
}

async function get(path: string) {
  const response = await createApp().request(path);
  const body = (await response.json()) as ErrorBody;

  return { status: response.status, body };
}

describe("handleKernelError persistence mapping", () => {
  it("maps unique constraint violations to 409 CONFLICT", async () => {
    const { status, body } = await get("/unique");

    expect(status).toBe(409);
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toBe("A record with the same unique value already exists.");
    expect(body.error.message).not.toContain("promotion");
  });

  it("maps foreign key violations to 422 INVALID_REFERENCE", async () => {
    const { status, body } = await get("/foreign-key");

    expect(status).toBe(422);
    expect(body.error.code).toBe("INVALID_REFERENCE");
    expect(body.error.message).toBe("A referenced record does not exist or is still in use.");
  });

  it("maps not-null violations to 400 VALIDATION_ERROR without leaking column details", async () => {
    const { status, body } = await get("/not-null");

    expect(status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toBe("A required field is missing or failed a constraint check.");
    expect(body.error.message).not.toContain("title");
  });

  it("maps check constraint violations to 400 VALIDATION_ERROR", async () => {
    const { status, body } = await get("/check-constraint");

    expect(status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toBe("A required field is missing or failed a constraint check.");
  });

  it("maps serialization failures to 409 SERIALIZATION_CONFLICT", async () => {
    const { status, body } = await get("/serialization");

    expect(status).toBe(409);
    expect(body.error.code).toBe("SERIALIZATION_CONFLICT");
    expect(body.error.message).toBe(
      "The operation conflicted with a concurrent transaction. Please retry.",
    );
  });

  it("maps database connection failures to 503 SERVICE_UNAVAILABLE without leaking driver text", async () => {
    const { status, body } = await get("/connection");

    expect(status).toBe(503);
    expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(body.error.message).not.toContain("connection terminated");
  });

  it("keeps the domain-specific insufficient inventory response", async () => {
    const { status, body } = await get("/inventory");

    expect(status).toBe(409);
    expect(body.error.code).toBe("INSUFFICIENT_INVENTORY");
    expect(body.error.details).toEqual({ available: 1, requested: 3 });
  });

  it("still honours ZayHttpError status and code", async () => {
    const { status, body } = await get("/http-error");

    expect(status).toBe(404);
    expect(body.error.code).toBe("ITEM_NOT_FOUND");
    expect(body.error.message).toBe("Item not found.");
  });

  it("hides technical driver text behind a 500 internal error", async () => {
    const { status, body } = await get("/crash");

    expect(status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.message).toBe("An unexpected error occurred.");
  });
});

describe("parsePagination", () => {
  it("truncates fractional limit and offset values to integers", async () => {
    const response = await createApp().request("/pagination?limit=10.7&offset=2.9");
    const body = (await response.json()) as { limit: number; offset: number };

    expect(response.status).toBe(200);
    expect(body.limit).toBe(10);
    expect(body.offset).toBe(2);
  });

  it("clamps out-of-range and non-finite pagination values safely", async () => {
    const response = await createApp().request("/pagination?limit=NaN&offset=-5");
    const body = (await response.json()) as { limit: number; offset: number };

    expect(response.status).toBe(200);
    expect(body.limit).toBe(20);
    expect(body.offset).toBe(0);
  });
});

describe("security and rate-limit middleware", () => {
  it("rejects both oversized Content-Length and chunked bodies without Content-Length with 413", async () => {
    const { createBodyLimitMiddleware } = await import("#http/middleware/security");
    const app = new Hono();
    app.use("*", createBodyLimitMiddleware(32));
    app.post("/echo", async (c) => c.json({ text: await c.req.text() }));

    // 1. Explicit Content-Length header over limit
    const headerRes = await app.request("/echo", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "x".repeat(64),
    });
    expect(headerRes.status).toBe(413);
    const headerBody = (await headerRes.json()) as { error: { code: string } };
    expect(headerBody.error.code).toBe("PAYLOAD_TOO_LARGE");

    // 2. Streamed / chunked body with no Content-Length header
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("a".repeat(20)));
        controller.enqueue(new TextEncoder().encode("b".repeat(20)));
        controller.close();
      },
    });
    const chunkedReq = new Request("https://api.zay.test/echo", {
      method: "POST",
      body: stream,
      duplex: "half",
    });
    const chunkedRes = await app.request(chunkedReq);
    expect(chunkedRes.status).toBe(413);
    const chunkedBody = (await chunkedRes.json()) as { error: { code: string } };
    expect(chunkedBody.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("returns canonical RATE_LIMITED code when rate limit is exceeded", async () => {
    const { createRateLimitMiddleware } = await import("#http/middleware/rate-limit");
    const app = new Hono();
    app.use("*", createRateLimitMiddleware({ maxRequests: 1, windowMs: 60_000 }));
    app.post("/limited", (c) => c.json({ ok: true }));

    const first = await app.request("/limited", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.42" },
    });
    expect(first.status).toBe(200);

    const second = await app.request("/limited", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.42" },
    });
    expect(second.status).toBe(429);
    const body = (await second.json()) as { error: { code: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
  });
});

describe("parseJsonBody and order capture input validation", () => {
  it("returns 400 INVALID_JSON for malformed or empty JSON bodies", async () => {
    const app = new Hono();
    app.onError(handleKernelError);
    app.post("/strict", async (c) => {
      const body = await parseJsonBody(c);
      return c.json(body);
    });

    const malformedRes = await app.request("/strict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-valid-json",
    });

    expect(malformedRes.status).toBe(400);
    const malformedBody = (await malformedRes.json()) as ErrorBody;
    expect(malformedBody.error.code).toBe("INVALID_JSON");

    const emptyRes = await app.request("/strict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "",
    });

    expect(emptyRes.status).toBe(400);
    const emptyBody = (await emptyRes.json()) as ErrorBody;
    expect(emptyBody.error.code).toBe("INVALID_JSON");
  });

  it("rejects malformed JSON and invalid capture amounts ('abc' and -5) with 400", async () => {
    const app = new Hono<ZayHonoEnv>();
    app.onError(handleKernelError);

    app.use("*", async (c, next) => {
      c.set("principal", {
        id: "usr_admin",
        email: "admin@zay.dev",
        roles: ["admin"],
      });
      await next();
    });

    const stubDeps = {
      orderService: {
        retrieve: async (id: string) => ({
          id,
          status: "pending",
          paymentStatus: "authorized",
          fulfillmentStatus: "not_fulfilled",
          items: [],
        }),
      },
      rbac: {
        hasPermission: () => true,
      },
    } as unknown as OrderAdminRouteDeps;

    app.route("/orders", createOrderAdminRouter(stubDeps));

    const stringAmountRes = await app.request("/orders/ord_1/capture", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount: "abc" }),
    });

    expect(stringAmountRes.status).toBe(400);
    const stringAmountBody = (await stringAmountRes.json()) as ErrorBody;
    expect(stringAmountBody.error.code).toBe("VALIDATION_ERROR");

    const negativeAmountRes = await app.request("/orders/ord_1/capture", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount: -5 }),
    });

    expect(negativeAmountRes.status).toBe(400);
    const negativeAmountBody = (await negativeAmountRes.json()) as ErrorBody;
    expect(negativeAmountBody.error.code).toBe("VALIDATION_ERROR");

    const malformedCaptureRes = await app.request("/orders/ord_1/capture", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad-json",
    });

    expect(malformedCaptureRes.status).toBe(400);
    const malformedCaptureBody = (await malformedCaptureRes.json()) as ErrorBody;
    expect(malformedCaptureBody.error.code).toBe("INVALID_JSON");
  });

  it("filters admin orders by customer_id", async () => {
    const app = new Hono<ZayHonoEnv>();
    app.onError(handleKernelError);
    app.use("*", async (c, next) => {
      c.set("principal", {
        id: "usr_admin",
        email: "admin@zay.dev",
        roles: ["admin"],
      });
      await next();
    });

    let receivedCustomerId: string | undefined;
    const stubDeps = {
      orderService: {
        listPaginated: async (filters: { customerId?: string }) => {
          receivedCustomerId = filters.customerId;
          return { orders: [], count: 0, limit: 20, offset: 0 };
        },
      },
      rbac: {
        hasPermission: () => true,
      },
    } as unknown as OrderAdminRouteDeps;
    app.route("/orders", createOrderAdminRouter(stubDeps));

    const response = await app.request("/orders?customer_id=cus_123");

    expect(response.status).toBe(200);
    expect(receivedCustomerId).toBe("cus_123");
  });

  it("uses customer_id, limit, and offset for the paginated customer event route", async () => {
    const app = new Hono<ZayHonoEnv>();
    app.onError(handleKernelError);
    app.use("*", async (c, next) => {
      c.set("principal", {
        id: "usr_admin",
        email: "admin@zay.dev",
        roles: ["admin"],
      });
      await next();
    });

    let receivedCustomerId: string | undefined;
    let receivedPagination: { limit?: number; offset?: number } | undefined;
    const stubDeps = {
      orderService: {
        listCustomerEvents: async (
          customerId: string,
          pagination: { limit?: number; offset?: number },
        ) => {
          receivedCustomerId = customerId;
          receivedPagination = pagination;
          return { events: [], count: 0, limit: 1, offset: 2 };
        },
      },
      rbac: {
        hasPermission: () => true,
      },
    } as unknown as OrderAdminRouteDeps;
    app.route("/orders", createOrderAdminRouter(stubDeps));

    const response = await app.request("/orders/events?customer_id=cus_123&limit=1&offset=2");

    expect(response.status).toBe(200);
    expect(receivedCustomerId).toBe("cus_123");
    expect(receivedPagination).toEqual({ limit: 1, offset: 2 });
  });
});

describe("ZAY_ERROR_CODES parity with @zay/utils", () => {
  it("resolves every canonical error code to a safe user-facing message", () => {
    for (const code of Object.values(ZAY_ERROR_CODES)) {
      const msg = getUserErrorMessage({ code }, "FALLBACK_SENTINEL");
      expect(typeof msg).toBe("string");
      expect(msg.length).toBeGreaterThan(0);
    }
  });

  it("supports custom defaultLimit and maxLimit in parsePagination", async () => {
    const app = new Hono();
    app.get("/custom", (c) => c.json(parsePagination(c, { defaultLimit: 50, maxLimit: 200 })));

    const defaultRes = await app.request("/custom");
    expect(await defaultRes.json()).toMatchObject({ limit: 50, offset: 0 });

    const clampedRes = await app.request("/custom?limit=999.7&offset=4.9");
    expect(await clampedRes.json()).toMatchObject({ limit: 200, offset: 4 });
  });
});

describe("Standardized HTTP error classes and logging", () => {
  it("constructs semantic ZayHttpError subclasses with status, code, message, and cause", () => {
    const rootCause = new Error("root cause");

    const notFound = new NotFoundError("Product not found.", { cause: rootCause });
    expect(notFound).toBeInstanceOf(ZayHttpError);
    expect(notFound.name).toBe("NotFoundError");
    expect(notFound.status).toBe(404);
    expect(notFound.code).toBe(ZAY_ERROR_CODES.NOT_FOUND);
    expect(notFound.message).toBe("Product not found.");
    expect(notFound.cause).toBe(rootCause);

    const validation = new ValidationError("Invalid product data.");
    expect(validation.status).toBe(400);
    expect(validation.code).toBe(ZAY_ERROR_CODES.VALIDATION_ERROR);

    const conflict = new ConflictError("Product already exists.");
    expect(conflict.status).toBe(409);
    expect(conflict.code).toBe(ZAY_ERROR_CODES.CONFLICT);

    const badRequest = new BadRequestError("Invalid invite token.");
    expect(badRequest.status).toBe(400);
    expect(badRequest.code).toBe(ZAY_ERROR_CODES.BAD_REQUEST);

    const unauthorized = new UnauthorizedError();
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.code).toBe(ZAY_ERROR_CODES.UNAUTHORIZED);

    const forbidden = new ForbiddenError();
    expect(forbidden.status).toBe(403);
    expect(forbidden.code).toBe(ZAY_ERROR_CODES.FORBIDDEN);
  });

  it("unwraps WorkflowExecutionError while preserving status codes and cause", () => {
    const inventoryErr = new InsufficientInventoryError({
      inventoryItemId: "inv_1",
      locationId: "loc_1",
      available: 2,
      requested: 5,
    });
    const invWorkflowErr = new WorkflowExecutionError({
      workflowName: "completeCart",
      runId: "wfr_1",
      failedStep: "reserve-inventory",
      causeError: inventoryErr,
      compensations: [],
    });
    const invHttp = toWorkflowHttpError(invWorkflowErr, "CHECKOUT_FAILED");
    expect(invHttp.status).toBe(409);
    expect(invHttp.code).toBe(ZAY_ERROR_CODES.INSUFFICIENT_INVENTORY);
    expect(invHttp.cause).toBe(inventoryErr);

    const connErr = new ConnectionError("socket closed");
    const connWorkflowErr = new WorkflowExecutionError({
      workflowName: "completeCart",
      runId: "wfr_2",
      failedStep: "persist-order",
      causeError: connErr,
      compensations: [],
    });
    const connHttp = toWorkflowHttpError(connWorkflowErr, "CHECKOUT_FAILED");
    expect(connHttp.status).toBe(503);
    expect(connHttp.code).toBe(ZAY_ERROR_CODES.SERVICE_UNAVAILABLE);
    expect(connHttp.cause).toBe(connErr);

    const genericCause = new Error("Shipping option is not eligible.");
    const genericWorkflowErr = new WorkflowExecutionError({
      workflowName: "completeCart",
      runId: "wfr_3",
      failedStep: "validate-shipping",
      causeError: genericCause,
      compensations: [],
    });
    const genericHttp = toWorkflowHttpError(genericWorkflowErr, "CHECKOUT_FAILED");
    expect(genericHttp.status).toBe(400);
    expect(genericHttp.code).toBe("CHECKOUT_FAILED");
    expect(genericHttp.message).toBe("Shipping option is not eligible.");
    expect(genericHttp.cause).toBe(genericCause);
  });

  it("redacts sensitive log keys while preserving original Error objects", () => {
    const originalError = new Error("db timeout");
    const redacted = redactLogContext({
      orderId: "ord_123",
      password: "secret-password",
      nested: {
        apiKey: "sk_live_1234567890",
        authorization: "Bearer abc123",
        safeField: "visible",
      },
      error: originalError,
    }) as Record<string, unknown>;

    expect(redacted.orderId).toBe("ord_123");
    expect(redacted.password).toBe("[REDACTED]");
    expect(redacted.nested).toEqual({
      apiKey: "[REDACTED]",
      authorization: "[REDACTED]",
      safeField: "visible",
    });
    expect(redacted.error).toBe(originalError);
  });

  it("logs standardized format with original error in handleKernelError and logNonCriticalError", async () => {
    const errorSpy = vi.spyOn(zayLogger, "error").mockImplementation(() => {});
    const warnSpy = vi.fn();

    try {
      const app = new Hono();
      app.onError(handleKernelError);
      const boom = new Error("unexpected failure");
      app.get("/boom", () => {
        throw boom;
      });

      const response = await app.request("/boom");
      expect(response.status).toBe(500);
      expect(errorSpy).toHaveBeenCalledWith("[Http] Failed to handle request", {
        requestId: undefined,
        error: boom,
      });

      logNonCriticalError("Order", boom, {
        info: vi.fn(),
        warn: warnSpy,
        error: vi.fn(),
      });
      expect(warnSpy).toHaveBeenCalledWith("[Order] Failed to complete non-critical operation", {
        scope: "Order",
        error: boom,
      });
    } finally {
      errorSpy.mockRestore();
    }
  });
});
