import { buildOriginUrl, PORTS } from "@zay/config";
import { updateSelfCustomerSchema } from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { assertSafeWebhookUrl, isPrivateOrReservedIp } from "#events/webhook-url-guard";
import { createRateLimitMiddleware } from "#http/middleware/rate-limit";
import { escapeCsvCell } from "#modules/product/taxonomy-routes";

describe("Security Hardening (SEC-01, SEC-02, SEC-03, SEC-06)", () => {
  describe("SEC-01: updateSelfCustomerSchema mass-assignment protection", () => {
    it("strips privileged fields (authUserId, email, hasAccount, metadata) while preserving allowed profile fields", () => {
      const parsed = updateSelfCustomerSchema.parse({
        firstName: "Aung",
        lastName: "Min",
        phone: "+95912345678",
        companyName: "Zay Goods",
        authUserId: "usr_hijacked",
        email: "attacker@example.com",
        hasAccount: false,
        metadata: { role: "admin" },
      });

      expect(parsed).toEqual({
        firstName: "Aung",
        lastName: "Min",
        phone: "+95912345678",
        companyName: "Zay Goods",
      });
      expect("authUserId" in parsed).toBe(false);
      expect("email" in parsed).toBe(false);
      expect("hasAccount" in parsed).toBe(false);
      expect("metadata" in parsed).toBe(false);
    });
  });

  describe("SEC-02: assertSafeWebhookUrl SSRF protection", () => {
    it("blocks loopback, link-local metadata, RFC1918 private, localhost, and IPv6 local/mapped URLs", () => {
      const blockedUrls = [
        "http://127.0.0.1/hook",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/internal",
        `${buildOriginUrl(PORTS.storefront)}/webhook`,
        "http://[::1]/hook",
        "http://[::ffff:127.0.0.1]/hook",
        "https://metadata.google.internal/computeMetadata/v1/",
        "https://service.internal/hook",
        "ftp://hooks.example.com/zay",
      ];

      for (const url of blockedUrls) {
        expect(() => assertSafeWebhookUrl(url), `expected ${url} to be blocked`).toThrow();
      }
    });

    it("allows valid public HTTPS webhook URLs", () => {
      const parsed = assertSafeWebhookUrl("https://hooks.example.com/zay");

      expect(parsed.hostname).toBe("hooks.example.com");
      expect(parsed.pathname).toBe("/zay");
      expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    });
  });

  describe("SEC-03: createRateLimitMiddleware trustProxy handling", () => {
    it("ignores spoofed leftmost X-Forwarded-For headers when trustProxy is false", async () => {
      const app = new Hono();
      app.use(
        "*",
        createRateLimitMiddleware({ maxRequests: 1, windowMs: 60_000, trustProxy: false }),
      );
      app.get("/ping", (c) => c.json({ ok: true }));

      const first = await app.request("/ping", {
        headers: { "x-forwarded-for": "198.51.100.1" },
      });
      expect(first.status).toBe(200);

      // Spoofing a different X-Forwarded-For IP still hits the same "local" bucket
      const second = await app.request("/ping", {
        headers: { "x-forwarded-for": "198.51.100.2" },
      });
      expect(second.status).toBe(429);
    });

    it("selects the client IP from the right when trustProxy is 1", async () => {
      const app = new Hono();
      app.use("*", createRateLimitMiddleware({ maxRequests: 1, windowMs: 60_000, trustProxy: 1 }));
      app.get("/ping", (c) => c.json({ ok: true }));

      const first = await app.request("/ping", {
        headers: { "x-forwarded-for": "10.0.0.1, 203.0.113.5" },
      });
      expect(first.status).toBe(200);

      // Spoofing the leftmost IP still resolves to the rightmost hop (203.0.113.5) and is rate limited
      const spoofed = await app.request("/ping", {
        headers: { "x-forwarded-for": "192.0.2.99, 203.0.113.5" },
      });
      expect(spoofed.status).toBe(429);

      // A genuinely different rightmost client IP gets its own bucket
      const differentClient = await app.request("/ping", {
        headers: { "x-forwarded-for": "10.0.0.1, 203.0.113.6" },
      });
      expect(differentClient.status).toBe(200);
    });
  });

  describe("SEC-06: escapeCsvCell formula injection neutralization", () => {
    it("prefixes dangerous leading characters with a single quote and quotes commas/newlines", () => {
      expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
      expect(escapeCsvCell("+1")).toBe("'+1");
      expect(escapeCsvCell("-1")).toBe("'-1");
      expect(escapeCsvCell("@SUM(1,2)")).toBe('"\'@SUM(1,2)"');
      expect(escapeCsvCell("Normal Product")).toBe("Normal Product");
    });
  });
});
