import {
  CheckConstraintViolationError,
  ConnectionError,
  ForeignKeyViolationError,
  InsufficientInventoryError,
  NotNullViolationError,
  SerializationFailureError,
  UniqueConstraintViolationError,
} from "@zay/db";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { handleKernelError, parsePagination, ZayHttpError } from "#http/utils";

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
