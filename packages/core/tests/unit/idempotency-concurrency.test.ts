import { PostgresIdempotencyRepository } from "@zay/db/internal";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createIdempotencyMiddleware } from "#http/middleware/idempotency";
import type { ZayHonoEnv } from "#rbac/middleware";
import { createTestDbClient } from "../helpers/test-db.js";

describe("Idempotency PostgreSQL Concurrency & Abandoned Lock Recovery", () => {
  it("prevents double execution under simultaneous requests and reclaims abandoned in_progress records", async () => {
    const dbClient = await createTestDbClient();
    const repo = new PostgresIdempotencyRepository(dbClient.db);

    let executions = 0;
    const app = new Hono<ZayHonoEnv>();
    app.use("*", createIdempotencyMiddleware(repo, { inProgressTimeoutMs: 50 }));
    app.post("/checkout", async (c) => {
      executions += 1;
      await new Promise((r) => setTimeout(r, 30));
      c.header("Location", `/orders/ord_${executions}`);

      return c.json({ data: { execution: executions } }, 201);
    });

    // 1. Two simultaneous requests with the same Idempotency-Key
    const [res1, res2] = await Promise.all([
      app.request("/checkout?region=mm", {
        method: "POST",
        headers: { "idempotency-key": "idem_concurrent_1", "Content-Type": "application/json" },
        body: JSON.stringify({ cartId: "cart_1" }),
      }),
      app.request("/checkout?region=mm", {
        method: "POST",
        headers: { "idempotency-key": "idem_concurrent_1", "Content-Type": "application/json" },
        body: JSON.stringify({ cartId: "cart_1" }),
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(executions).toBe(1);

    // 2. Subsequent replay returns 201 + preserved Location header without re-executing
    const replay = await app.request("/checkout?region=mm", {
      method: "POST",
      headers: { "idempotency-key": "idem_concurrent_1", "Content-Type": "application/json" },
      body: JSON.stringify({ cartId: "cart_1" }),
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect(replay.headers.get("location")).toBe("/orders/ord_1");
    expect(executions).toBe(1);

    // 3. Same key with different query param returns 409 IDEMPOTENCY_KEY_MISMATCH
    const mismatch = await app.request("/checkout?region=us", {
      method: "POST",
      headers: { "idempotency-key": "idem_concurrent_1", "Content-Type": "application/json" },
      body: JSON.stringify({ cartId: "cart_1" }),
    });
    expect(mismatch.status).toBe(409);

    // 4. Abandoned in_progress record (simulating a crashed worker) is reclaimed after timeout
    await repo.acquire({
      key: "idem_crashed_1",
      method: "POST",
      path: "/checkout",
      requestHash: "stale-hash",
    });
    await new Promise((r) => setTimeout(r, 70));

    const recovered = await app.request("/checkout?region=mm", {
      method: "POST",
      headers: { "idempotency-key": "idem_crashed_1", "Content-Type": "application/json" },
      body: JSON.stringify({ cartId: "cart_2" }),
    });
    expect(recovered.status).toBe(201);
    expect(executions).toBe(2);
  });
});
