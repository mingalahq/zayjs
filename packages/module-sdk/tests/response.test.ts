import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  buildPaginationMetadata,
  extractRequestId,
  type ResponseContextLike,
  respond,
} from "../src/response/index.js";

function createMockContext(requestId?: string): {
  context: ResponseContextLike;
  captured: { payload: unknown; status: number };
} {
  const captured = { payload: undefined as unknown, status: 0 };
  const jsonFn = (data: unknown, status?: number) => {
    const resolvedStatus = status ?? 200;
    captured.payload = data;
    captured.status = resolvedStatus;

    return new Response(JSON.stringify(data), {
      status: resolvedStatus,
      headers: { "Content-Type": "application/json" },
    });
  };
  const bodyFn = (data: null, status?: number) => {
    const resolvedStatus = status ?? 204;
    captured.payload = data;
    captured.status = resolvedStatus;

    return new Response(null, { status: resolvedStatus });
  };
  const getFn = (key: string) => (key === "requestId" ? requestId : undefined);
  const context: ResponseContextLike = {
    json: jsonFn as ResponseContextLike["json"],
    body: bodyFn as ResponseContextLike["body"],
    get: getFn as ResponseContextLike["get"],
  };

  return { context, captured };
}

describe("respond HTTP helpers", () => {
  it("formats ok, created, accepted, and noContent envelopes with exact status codes", () => {
    const okMock = createMockContext();
    respond.ok(okMock.context, { id: "prod_1" });
    expect(okMock.captured).toEqual({ status: 200, payload: { data: { id: "prod_1" } } });

    const createdMock = createMockContext();
    respond.created(createdMock.context, { id: "inv_1" });
    expect(createdMock.captured).toEqual({
      status: 201,
      payload: { data: { id: "inv_1" } },
    });

    const acceptedMock = createMockContext();
    respond.accepted(acceptedMock.context, { jobId: "job_1" });
    expect(acceptedMock.captured).toEqual({
      status: 202,
      payload: { data: { jobId: "job_1" } },
    });

    const noContentMock = createMockContext();
    respond.noContent(noContentMock.context);
    expect(noContentMock.captured).toEqual({ status: 204, payload: null });
  });

  it("formats paginated list envelopes with data and metadata", () => {
    const mock = createMockContext();
    respond.list(mock.context, [{ id: "1" }, { id: "2" }], {
      count: 42,
      limit: 20,
      offset: 20,
    });
    expect(mock.captured).toEqual({
      status: 200,
      payload: {
        data: [{ id: "1" }, { id: "2" }],
        metadata: { count: 42, limit: 20, offset: 20 },
      },
    });
  });

  it("formats structured errors with request_id and sanitizes SQL/stack leaks", () => {
    const notFoundMock = createMockContext("req_abc123");
    respond.error(notFoundMock.context, {
      status: 404,
      code: "INVENTORY_ITEM_NOT_FOUND",
      message: "Inventory item not found.",
    });
    expect(notFoundMock.captured).toEqual({
      status: 404,
      payload: {
        error: {
          code: "INVENTORY_ITEM_NOT_FOUND",
          message: "Inventory item not found.",
          details: null,
          request_id: "req_abc123",
        },
      },
    });

    const sqlLeakMock = createMockContext("req_leak");
    respond.error(
      sqlLeakMock.context,
      new Error(
        'insert or update on table "zay_user_role" violates foreign key constraint "fk_role"',
      ),
    );
    expect(sqlLeakMock.captured).toEqual({
      status: 500,
      payload: {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred.",
          details: null,
          request_id: "req_leak",
        },
      },
    });

    const pgCodeLeak = createMockContext("req_pg");
    respond.error(
      pgCodeLeak.context,
      Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
        code: "ECONNREFUSED",
        details: { host: "127.0.0.1" },
      }),
    );
    expect(pgCodeLeak.captured).toEqual({
      status: 500,
      payload: {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred.",
          details: null,
          request_id: "req_pg",
        },
      },
    });

    const timeoutMock = createMockContext("req_timeout");
    respond.error(timeoutMock.context, {
      status: 408,
      code: "REQUEST_TIMEOUT",
      message: "Request timed out.",
    });
    expect(timeoutMock.captured.status).toBe(408);
  });

  it("formats ZodError validation failures with 400 status and issue details", () => {
    const parsed = z.object({ title: z.string().min(1) }).safeParse({ title: "" });
    expect(parsed.success).toBe(false);

    const mock = createMockContext("req_val");
    respond.error(mock.context, parsed.error);
    expect(mock.captured.status).toBe(400);
    expect(mock.captured.payload).toMatchObject({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
        request_id: "req_val",
      },
    });
  });
});

describe("buildPaginationMetadata", () => {
  it.each([
    { limit: 0.5, expected: 1 },
    { limit: 0.999, expected: 1 },
    { limit: 1, expected: 1 },
    { limit: 1.5, expected: 1 },
    { limit: 20, expected: 20 },
    { limit: 250, expected: 250 },
  ])("reports a positive limit of $limit as $expected", ({ limit, expected }) => {
    expect(buildPaginationMetadata(3, { limit }).limit).toBe(expected);
  });

  it.each([0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, undefined])(
    "falls back to the item count, at least 20, for a limit of %s",
    (limit) => {
      expect(buildPaginationMetadata(3, { limit }).limit).toBe(20);
      expect(buildPaginationMetadata(30, { limit }).limit).toBe(30);
    },
  );

  it("rounds count and offset down and replaces negative values", () => {
    expect(buildPaginationMetadata(3, { count: 41.9, limit: 10, offset: 20.7 })).toEqual({
      count: 41,
      limit: 10,
      offset: 20,
    });
    expect(buildPaginationMetadata(3, { count: -1, limit: 10, offset: -1 })).toEqual({
      count: 3,
      limit: 10,
      offset: 0,
    });
  });
});

describe("extractRequestId", () => {
  it("returns the request ID set on the context", () => {
    expect(extractRequestId(createMockContext("req_1").context)).toBe("req_1");
  });

  it("returns undefined when the ID is missing, empty, or not a string", () => {
    const { context } = createMockContext();

    expect(extractRequestId(context)).toBeUndefined();
    expect(extractRequestId(createMockContext("").context)).toBeUndefined();
    expect(extractRequestId({ ...context, get: () => 42 })).toBeUndefined();
    expect(extractRequestId({ json: context.json, body: context.body })).toBeUndefined();
  });

  it("surfaces an error thrown by a custom context instead of hiding it", () => {
    const { context } = createMockContext();
    const brokenContext: ResponseContextLike = {
      ...context,
      get: () => {
        throw new Error("context store unavailable");
      },
    };

    expect(() => extractRequestId(brokenContext)).toThrow("context store unavailable");
  });
});

describe("5xx error codes", () => {
  it("keeps canonical codes but still hides the message and details", () => {
    const { context, captured } = createMockContext("req_setup");
    respond.error(context, {
      status: 500,
      code: "SETUP_FAILED",
      message: "relation zay_user is missing",
      details: { table: "zay_user" },
    });

    expect(captured).toEqual({
      status: 500,
      payload: {
        error: {
          code: "SETUP_FAILED",
          message: "An unexpected error occurred.",
          details: null,
          request_id: "req_setup",
        },
      },
    });
  });
});

describe("respond.error message safety", () => {
  it.each([
    ["Please select one item from the list.", "Please select one item from the list."],
    ["Webhook https://user:pass@example.com failed", "An unexpected error occurred."],
  ])("returns a safe message for %j", (message, expected) => {
    const { context, captured } = createMockContext();
    respond.error(context, { status: 400, code: "BAD_REQUEST", message });

    expect(captured.payload).toMatchObject({ error: { message: expected } });
  });
});
