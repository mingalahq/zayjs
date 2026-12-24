import { describe, expect, it } from "vitest";
import { getDiagnosticMessage } from "#kernel/diagnostics";

describe("getDiagnosticMessage", () => {
  it("keeps technical details that operators need", () => {
    const message = "ENOENT: no such file or directory, open '/srv/zay/dist/index.js'";

    expect(getDiagnosticMessage(new Error(message))).toBe(message);
    expect(getDiagnosticMessage({ message: "adapter offline" })).toBe("adapter offline");
    expect(getDiagnosticMessage("plain failure")).toBe("plain failure");
    expect(getDiagnosticMessage(new TypeError())).toBe("TypeError");
    expect(getDiagnosticMessage(undefined)).toBe("undefined");
  });

  it.each([
    "connect postgres://admin:hunter2@db:5432/zay failed",
    "redis://:hunter2@10.0.0.4:6379 refused",
    "Authorization: Bearer hunter2",
    "sk_zay_hunter2 rejected",
    "whsec_hunter2 mismatch",
    "DB_PASSWORD=hunter2 rejected",
    'body {"token":"hunter2"}',
    "GET /invite?token=hunter2&next=/ failed",
  ])("masks the credential in %j", (message) => {
    const result = getDiagnosticMessage(new Error(message));

    expect(result).not.toContain("hunter2");
    expect(result).toContain("[REDACTED]");
  });

  it("limits very long messages", () => {
    expect(getDiagnosticMessage(new Error("a".repeat(10_000)))).toHaveLength(4000);
  });
});
