import { respond } from "@zay/module-sdk";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createRequestContextMiddleware } from "#http/middleware/request-context";
import { ZayHttpError } from "#http/utils";
import type { ZayHonoEnv } from "#rbac/middleware";

describe("respond Hono HTTP integration", () => {
  const app = new Hono<ZayHonoEnv>();
  app.use("*", createRequestContextMiddleware());

  app.get("/items", (c) =>
    respond.list(c, [{ id: "inv_1", title: "Cotton Tee" }], {
      count: 1,
      limit: 20,
      offset: 0,
    }),
  );

  app.post("/items", async (c) => {
    const schema = z.object({ title: z.string().min(1) });
    const parsed = schema.safeParse(await c.req.json());

    if (!parsed.success) {
      return respond.error(c, parsed.error);
    }

    return respond.created(c, { id: "inv_2", title: parsed.data.title });
  });

  app.post("/jobs", (c) => respond.accepted(c, { job_id: "job_99", status: "queued" }));
  app.delete("/items/:id", (c) => respond.noContent(c));

  app.get("/not-found", (c) =>
    respond.error(c, new ZayHttpError(404, "ITEM_NOT_FOUND", "Item not found.")),
  );

  app.get("/crash", (c) =>
    respond.error(
      c,
      new Error('relation "inventory_item" does not exist at /Users/dev/app.ts:12:4'),
    ),
  );

  it("returns standardized 200 list, 201 created, 202 accepted, and 204 noContent responses", async () => {
    const listRes = await app.request("/items");
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toEqual({
      data: [{ id: "inv_1", title: "Cotton Tee" }],
      metadata: { count: 1, limit: 20, offset: 0 },
    });

    const createRes = await app.request("/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Linen Shirt" }),
    });
    expect(createRes.status).toBe(201);
    expect(await createRes.json()).toEqual({
      data: { id: "inv_2", title: "Linen Shirt" },
    });

    const acceptedRes = await app.request("/jobs", { method: "POST" });
    expect(acceptedRes.status).toBe(202);
    expect(await acceptedRes.json()).toEqual({
      data: { job_id: "job_99", status: "queued" },
    });

    const deleteRes = await app.request("/items/inv_1", { method: "DELETE" });
    expect(deleteRes.status).toBe(204);
    expect(await deleteRes.text()).toBe("");
  });

  it("propagates X-Request-Id middleware header into error.request_id and redacts 500 leaks", async () => {
    const notFoundRes = await app.request("/not-found", {
      headers: { "X-Request-Id": "req_trace_404" },
    });
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get("x-request-id")).toBe("req_trace_404");
    expect(await notFoundRes.json()).toEqual({
      error: {
        code: "ITEM_NOT_FOUND",
        message: "Item not found.",
        details: null,
        request_id: "req_trace_404",
      },
    });

    const crashRes = await app.request("/crash", {
      headers: { "X-Request-Id": "req_trace_500" },
    });
    expect(crashRes.status).toBe(500);
    expect(await crashRes.json()).toEqual({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
        details: null,
        request_id: "req_trace_500",
      },
    });
  });
});
