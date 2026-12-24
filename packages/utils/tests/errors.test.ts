import { describe, expect, it } from "vitest";
import { formatActionError, getUserErrorMessage, isInternalErrorMessage } from "../src/errors.js";

describe("safe user error mapping", () => {
  it("maps structured backend error codes to safe human-readable messages", () => {
    expect(getUserErrorMessage({ code: "UNAUTHORIZED", message: "jwt expired" })).toBe(
      "Your session has expired. Please sign in again.",
    );
    expect(getUserErrorMessage({ code: "FORBIDDEN", message: "Missing settings:manage" })).toBe(
      "You do not have permission to perform this action.",
    );
    expect(getUserErrorMessage({ code: "RATE_LIMITED" })).toBe(
      "Too many requests. Please wait a moment and try again.",
    );
    expect(getUserErrorMessage({ code: "INTERNAL_ERROR", message: "db exploded" })).toBe(
      "Something went wrong on our side. Please try again.",
    );
  });

  it("preserves clean validation messages while redacting technical leaks", () => {
    expect(
      getUserErrorMessage({
        code: "VALIDATION_ERROR",
        message: "SKU must be unique within this store.",
      }),
    ).toBe("SKU must be unique within this store.");

    const fkError = new Error(
      'insert or update on table "zay_user_role" violates foreign key constraint "zay_user_role_role_id_zay_role_id_fk"',
    );
    expect(isInternalErrorMessage(fkError.message)).toBe(true);
    expect(getUserErrorMessage(fkError)).toBe("Something went wrong. Please try again.");
  });

  it("does not falsely redact normal English containing 'select' or 'update' while still catching SQL", () => {
    expect(isInternalErrorMessage("Please select a shipping method.")).toBe(false);
    expect(isInternalErrorMessage("Unable to update shipping address.")).toBe(false);
    expect(
      getUserErrorMessage({
        code: "VALIDATION_ERROR",
        message: "Please select a shipping method.",
      }),
    ).toBe("Please select a shipping method.");

    expect(isInternalErrorMessage("SELECT * FROM users WHERE id = $1")).toBe(true);
    expect(isInternalErrorMessage("UPDATE products SET price = 0")).toBe(true);
    expect(isInternalErrorMessage("INSERT INTO orders VALUES (1)")).toBe(true);
  });

  it("maps network and 5xx HTTP errors safely", () => {
    expect(getUserErrorMessage(new TypeError("Failed to fetch"))).toBe(
      "Unable to reach the server. Check your connection and try again.",
    );
    expect(
      getUserErrorMessage({
        status: 500,
        message: 'relation "order_item" does not exist',
      }),
    ).toBe("Something went wrong on our side. Please try again.");
  });

  it("redacts stack traces, internal file paths, and raw 401/403 status messages without over-matching UI routes", () => {
    const stackMsg =
      "ReferenceError: foo is not defined\n    at Object.handler (/Users/dev/zayjs/server.ts:42:10)";
    expect(isInternalErrorMessage(stackMsg)).toBe(true);
    expect(getUserErrorMessage(new Error(stackMsg), "Unable to save changes.")).toBe(
      "Unable to save changes.",
    );
    expect(isInternalErrorMessage("Open /app/settings to configure")).toBe(false);
    expect(getUserErrorMessage({ status: 401, message: "jwt malformed" })).toBe(
      "Your session has expired. Please sign in again.",
    );
    expect(getUserErrorMessage({ status: 403, message: "Missing orders:write" })).toBe(
      "You do not have permission to perform this action.",
    );
  });

  it("formats standardized action error payloads", () => {
    expect(formatActionError("delete", "product", { code: "FORBIDDEN" })).toEqual({
      title: "Unable to delete product.",
      description: "You do not have permission to perform this action.",
    });
  });
});

describe("isInternalErrorMessage", () => {
  it.each([
    "connect failed postgres://admin:s3cret@db.internal:5432/zay",
    "redis://:pw@10.0.0.4:6379 unreachable",
    "Fetch https://user:pass@example.com/hook failed",
    "Invalid Authorization: Bearer abc123.def456",
    "Key sk_zay_0123456789abcdef rejected",
    "Bad signature for whsec_0123456789abcdef",
    "Jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig rejected",
    "JWT_SECRET=hunter2 is too short",
    'Invalid payload {"password":"hunter2"}',
  ])("hides credentials in %j", (message) => {
    expect(isInternalErrorMessage(message)).toBe(true);
  });

  it.each([
    'Failed query: select "id" from "zay_order"',
    'select "id", "email" from "zay_customer" where "id" = $1',
    "select id\nfrom users",
    "delete from zay_cart where id = 1",
    "update zay_cart set total = 0",
    'column "x" of relation "zay_order" does not exist',
    "password authentication failed for user zay",
    "Cannot read properties of undefined (reading 'id')",
    "order.total is not a function",
    "Unexpected token < in JSON at position 0",
    "Cannot find module './dist/index.js'",
    "getaddrinfo EAI_AGAIN db",
    "ENOENT: no such file or directory, open '/etc/zay.json'",
    "failed at file:///opt/zay/index.js:1:2",
    "D:\\srv\\zay\\index.ts",
  ])("hides technical details in %j", (message) => {
    expect(isInternalErrorMessage(message)).toBe(true);
  });

  it.each([
    "Password must be at least 8 characters.",
    "Token is required.",
    "This API key token is invalid.",
    "Bearer authentication is required.",
    "Please select one item from the list.",
    "Select a product from the catalog.",
    "Delete from the list first.",
    "Unable to update inventory set for this store.",
    "Create table reservation failed because the table is taken.",
    'Role "Manager" already exists.',
    "Metadata is not valid JSON.",
    "Shipping price is not defined for this region.",
    "Use an https URL such as https://example.com/home/sale/ instead.",
    "Open /settings/regions to continue.",
    "SKU must be unique (error at row 3:14).",
  ])("keeps the user-facing message %j", (message) => {
    expect(isInternalErrorMessage(message)).toBe(false);
    expect(getUserErrorMessage({ code: "VALIDATION_ERROR", message })).toBe(message);
  });

  it("stays fast on input crafted to slow down the SQL patterns", () => {
    const crafted = [
      `Cart "select${" ".repeat(1900)}x" not found`,
      `select ${"a,".repeat(900)}`,
      "SELECT ".repeat(280),
      "select".padEnd(2_000_000, " "),
    ];
    const startedAt = performance.now();

    for (const message of crafted) {
      isInternalErrorMessage(message);
    }

    // The previous pattern needed several seconds for the first message alone.
    expect(performance.now() - startedAt).toBeLessThan(500);
  });

  it("treats very long messages as internal", () => {
    expect(isInternalErrorMessage("a".repeat(2000))).toBe(false);
    expect(isInternalErrorMessage("a".repeat(2001))).toBe(true);
  });
});

describe("network wording", () => {
  it("only means a connection failure when no server answered", () => {
    const message = "Network error rate must be below 5.";

    expect(getUserErrorMessage({ code: "VALIDATION_ERROR", status: 422, message })).toBe(message);
    expect(getUserErrorMessage({ status: 422, message })).toBe(message);
    expect(getUserErrorMessage({ status: 0, message: "Failed to fetch" })).toContain(
      "Unable to reach the server",
    );
  });
});
