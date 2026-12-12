import { ZAY_ERROR_CODES } from "@zay/types";
import { describe, expect, it } from "vitest";
import { createZaySDK, ZayApiError } from "../src/index.js";

describe("@zay/js-sdk client error handling & namespace contracts", () => {
  it("throws structured ZayApiError on non-JSON 200 responses", async () => {
    const sdk = createZaySDK({
      baseUrl: "https://api.example.com",
      fetch: async () =>
        new Response("<html>Bad Gateway</html>", {
          status: 200,
          headers: { "x-request-id": "req_invalid_json" },
        }),
    });

    await expect(sdk.store.products.list()).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ZayApiError &&
        err.code === "INVALID_JSON_RESPONSE" &&
        err.status === 200 &&
        err.requestId === "req_invalid_json"
      );
    });
  });

  it("recognizes all canonical 409 idempotency conflict codes on ZayApiError", () => {
    for (const code of [
      ZAY_ERROR_CODES.IDEMPOTENCY_CONFLICT,
      ZAY_ERROR_CODES.IDEMPOTENCY_IN_PROGRESS,
      ZAY_ERROR_CODES.IDEMPOTENCY_KEY_MISMATCH,
    ]) {
      const err = new ZayApiError({ status: 409, code, message: "Conflict" });
      expect(err.isIdempotencyConflict).toBe(true);
    }

    const nonConflict = new ZayApiError({ status: 409, code: "CONFLICT", message: "Duplicate" });
    expect(nonConflict.isIdempotencyConflict).toBe(false);
  });

  it("routes modular admin namespace calls to the expected paths, verbs, and envelopes", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    const sdk = createZaySDK({
      baseUrl: "https://api.example.com",
      auth: { mode: "api-key", secretKey: "sk_zay_test" },
      fetch: async (input, init) => {
        calls.push({ method: init?.method ?? "GET", url: String(input) });
        return new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    await sdk.admin.products.list({ q: "tee", limit: 10 });
    await sdk.admin.orders.retrieve("ord_1");
    await sdk.admin.draftOrders.complete("dord_1");
    await sdk.admin.customers.list({ limit: 5 });
    await sdk.admin.regions.list();
    await sdk.admin.workflows.listExecutions({ limit: 20 });

    expect(calls).toEqual([
      { method: "GET", url: "https://api.example.com/admin/products?q=tee&limit=10" },
      { method: "GET", url: "https://api.example.com/admin/orders/ord_1" },
      { method: "POST", url: "https://api.example.com/admin/draft-orders/dord_1/convert" },
      { method: "GET", url: "https://api.example.com/admin/customers?limit=5" },
      { method: "GET", url: "https://api.example.com/admin/regions" },
      { method: "GET", url: "https://api.example.com/admin/workflows/executions?limit=20" },
    ]);
  });

  it("handles JSON null/primitive error bodies without throwing TypeError and sends credentials in cookie mode", async () => {
    let seenCredentials: RequestCredentials | undefined;
    const sdk = createZaySDK({
      baseUrl: "https://api.example.com",
      auth: { mode: "cookie" },
      fetch: async (_input, init) => {
        seenCredentials = init?.credentials;
        return new Response("null", {
          status: 502,
          statusText: "Bad Gateway",
          headers: { "content-type": "application/json" },
        });
      },
    });

    await expect(sdk.store.products.list()).rejects.toSatisfy((err: unknown) => {
      return err instanceof ZayApiError && err.status === 502 && err.message === "Bad Gateway";
    });
    expect(seenCredentials).toBe("include");
  });
});
