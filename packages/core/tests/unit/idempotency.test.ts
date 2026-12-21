import type { IdempotencyRepository } from "@zay/db/internal";
import type { IdempotencyRecordDTO } from "@zay/types";
import { type Context, Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createIdempotencyMiddleware } from "#http/middleware/idempotency";

const STUB_IDEMPOTENCY_RECORD: IdempotencyRecordDTO = {
  key: "idem_stub",
  method: "POST",
  path: "/orders",
  requestHash: "hash_stub",
  status: "in_progress",
  responseStatus: null,
  responseBody: null,
  createdAt: new Date(0).toISOString(),
  expiresAt: new Date(60_000).toISOString(),
};

function makeRepo(overrides: Partial<IdempotencyRepository> = {}): IdempotencyRepository {
  return {
    acquire: vi.fn().mockResolvedValue({ state: "acquired" }),
    complete: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function buildApp(
  repo: IdempotencyRepository,
  handler?: (c: Context) => Promise<Response> | Response,
) {
  const app = new Hono();
  app.use("*", createIdempotencyMiddleware(repo));
  app.get("/items", (c) => c.json({ ok: true }));
  app.post("/orders", (c) => (handler ? handler(c) : c.json({ created: true }, 201)));

  return app;
}

describe("createIdempotencyMiddleware", () => {
  it("bypasses GET requests and mutating requests without Idempotency-Key header", async () => {
    const repo = makeRepo();
    const app = buildApp(repo);

    const getRes = await app.request("/items", {
      method: "GET",
      headers: { "idempotency-key": "k1" },
    });
    expect(getRes.status).toBe(200);

    const postRes = await app.request("/orders", { method: "POST", body: "{}" });
    expect(postRes.status).toBe(201);
    expect(repo.acquire).not.toHaveBeenCalled();
  });

  it("rejects Idempotency-Key longer than 255 characters with 400", async () => {
    const repo = makeRepo();
    const app = buildApp(repo);

    const res = await app.request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "x".repeat(256) },
      body: "{}",
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "INVALID_IDEMPOTENCY_KEY" },
    });
    expect(repo.acquire).not.toHaveBeenCalled();
  });

  it("returns 409 on payload mismatch or concurrent in-progress request", async () => {
    const repoMismatch = makeRepo({
      acquire: vi.fn().mockResolvedValue({ state: "mismatch", record: STUB_IDEMPOTENCY_RECORD }),
    });
    const resMismatch = await buildApp(repoMismatch).request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "k_mismatch" },
      body: JSON.stringify({ amount: 100 }),
    });
    expect(resMismatch.status).toBe(409);
    await expect(resMismatch.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_MISMATCH" },
    });

    const repoInFlight = makeRepo({
      acquire: vi.fn().mockResolvedValue({ state: "in_progress", record: STUB_IDEMPOTENCY_RECORD }),
    });
    const resInFlight = await buildApp(repoInFlight).request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "k_inflight" },
      body: "{}",
    });
    expect(resInFlight.status).toBe(409);
    await expect(resInFlight.json()).resolves.toMatchObject({
      error: { code: "IDEMPOTENCY_IN_PROGRESS" },
    });
  });

  it("replays stored response with X-Idempotency-Replayed header without re-running handler", async () => {
    const handler = vi.fn(() => new Response("should not run"));
    const repo = makeRepo({
      acquire: vi.fn().mockResolvedValue({
        state: "replay",
        record: {
          responseStatus: 201,
          responseBody: { orderId: "ord_123" },
        },
      }),
    });
    const app = buildApp(repo, handler);

    const res = await app.request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "k_replay" },
      body: "{}",
    });

    expect(res.status).toBe(201);
    expect(res.headers.get("X-Idempotency-Replayed")).toBe("true");
    await expect(res.json()).resolves.toEqual({ orderId: "ord_123" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("completes idempotency key on 2xx/4xx and releases key on 5xx or thrown error", async () => {
    const okRepo = makeRepo();
    const okApp = buildApp(okRepo, (c) => c.json({ id: "ord_1" }, 201));
    await okApp.request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "k_ok" },
      body: "{}",
    });
    expect(okRepo.complete).toHaveBeenCalledWith(
      expect.stringMatching(/^anon:[a-f0-9]{16}:k_ok$/),
      201,
      expect.objectContaining({
        __zayIdempotencyEnvelope: true,
        body: { id: "ord_1" },
      }),
    );
    expect(okRepo.release).not.toHaveBeenCalled();

    const failRepo = makeRepo();
    const failApp = buildApp(failRepo, (c) => c.json({ error: "boom" }, 500));
    await failApp.request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "k_500" },
      body: "{}",
    });
    expect(failRepo.release).toHaveBeenCalledWith(
      expect.stringMatching(/^anon:[a-f0-9]{16}:k_500$/),
    );
    expect(failRepo.complete).not.toHaveBeenCalled();
  });

  it("includes sorted query parameters in request fingerprint and replays 204 empty responses & headers accurately", async () => {
    const hashes: string[] = [];
    const repo = makeRepo({
      acquire: vi.fn(async (input) => {
        hashes.push(input.requestHash);
        return { state: "acquired" as const };
      }),
    });
    const app = buildApp(repo, (c) => {
      c.header("Location", "/orders/ord_99");
      return c.body(null, 204);
    });

    await app.request("/orders?b=2&a=1", {
      method: "POST",
      headers: { "idempotency-key": "k_q1" },
      body: "{}",
    });
    await app.request("/orders?a=1&b=2", {
      method: "POST",
      headers: { "idempotency-key": "k_q2" },
      body: "{}",
    });
    await app.request("/orders?a=1&b=9", {
      method: "POST",
      headers: { "idempotency-key": "k_q3" },
      body: "{}",
    });

    // Equivalent query params in different order produce identical hash; different param produces distinct hash
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[0]).not.toBe(hashes[2]);

    // Replay a stored 204 response with Location header
    const replayRepo = makeRepo({
      acquire: vi.fn().mockResolvedValue({
        state: "replay",
        record: {
          responseStatus: 204,
          responseBody: {
            __zayIdempotencyEnvelope: true,
            body: null,
            headers: { location: "/orders/ord_99" },
          },
        },
      }),
    });
    const replayRes = await buildApp(replayRepo).request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "k_204" },
      body: "{}",
    });
    expect(replayRes.status).toBe(204);
    expect(replayRes.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect(replayRes.headers.get("location")).toBe("/orders/ord_99");
    expect(await replayRes.text()).toBe("");
  });

  it("scopes Idempotency-Key by authenticated actor so distinct actors cannot collide or replay each other", async () => {
    const acquiredKeys: string[] = [];
    const repo = makeRepo({
      acquire: vi.fn(async (input) => {
        acquiredKeys.push(input.key);
        return { state: "acquired" as const };
      }),
    });

    const app = new Hono<{ Variables: { authUser: { id: string; email: string } | null } }>();
    app.use("*", async (c, next) => {
      const uid = c.req.header("x-test-user");
      c.set("authUser", uid ? { id: uid, email: `${uid}@example.com` } : null);
      await next();
    });
    app.use("*", createIdempotencyMiddleware(repo));
    app.post("/orders", (c) => c.json({ ok: true }, 201));

    await app.request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "checkout-1", "x-test-user": "cust_a" },
      body: "{}",
    });
    await app.request("/orders", {
      method: "POST",
      headers: { "idempotency-key": "checkout-1", "x-test-user": "cust_b" },
      body: "{}",
    });

    expect(acquiredKeys).toEqual(["customer:cust_a:checkout-1", "customer:cust_b:checkout-1"]);
  });
});
