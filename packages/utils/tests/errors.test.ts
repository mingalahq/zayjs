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
