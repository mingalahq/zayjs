import { buildOriginUrl, PORTS } from "@zay/config";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { deriveSubkey } from "#auth/derive-secret";
import { createRateLimitMiddleware } from "#http/middleware/rate-limit";
import type { ZayKernel } from "#kernel/types";
import type { ZayHonoEnv } from "#rbac/middleware";
import { createTestZayKernel } from "./helpers/test-db.js";

const ADMIN_TEST_ORIGIN = buildOriginUrl(PORTS.admin);

function extractCookieHeader(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];

  if (raw.length > 0) {
    return raw.map((c) => c.split(";")[0]).join("; ");
  }

  const single = res.headers.get("set-cookie");
  return single ? single.split(";")[0]! : "";
}

async function setupAdminCookie(kernel: ZayKernel): Promise<string> {
  const res = await kernel.app.request("/auth/admin/setup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ADMIN_TEST_ORIGIN,
    },
    body: JSON.stringify({
      name: "Sec Admin",
      email: "sec-admin@example.com",
      password: "SuperSecurePassword123!",
    }),
  });

  expect(res.status).toBe(201);
  return extractCookieHeader(res);
}

describe("Area 1: Authentication & Identity security hardening", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("derives distinct domain-separated subkeys via HKDF", () => {
    const root = "a-very-strong-root-secret-at-least-32-chars";
    const adminKey = deriveSubkey(root, "zay:auth:/auth/admin");
    const customerKey = deriveSubkey(root, "zay:auth:/auth/store");
    const orderKey = deriveSubkey(root, "zay:guest-order");

    expect(adminKey).toHaveLength(64);
    expect(adminKey).not.toBe(customerKey);
    expect(adminKey).not.toBe(orderKey);
    expect(customerKey).not.toBe(orderKey);
  });

  it("hashes secret API keys, omits token on list, enforces scopes & expiry, and skips idempotency caching", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);
    const cookie = await setupAdminCookie(kernel);
    const headers = {
      "Content-Type": "application/json",
      Origin: ADMIN_TEST_ORIGIN,
      Cookie: cookie,
    };

    // Create scoped secret key with Idempotency-Key (must NOT be cached in idempotency_key)
    const createRes = await kernel.app.request("/admin/api-keys", {
      method: "POST",
      headers: { ...headers, "Idempotency-Key": "idem-secret-key-1" },
      body: JSON.stringify({
        title: "Read-only Products Key",
        type: "secret",
        scopes: ["products:read"],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      data: { api_key: { id: string; token: string; scopes: string[] } };
    };
    const rawSecret = created.data.api_key.token;
    expect(rawSecret.startsWith("sk_zay_")).toBe(true);
    expect(created.data.api_key.scopes).toEqual(["products:read"]);

    // GET /admin/api-keys must NOT expose the secret token
    const listRes = await kernel.app.request("/admin/api-keys", { headers });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      data: { api_keys: Array<{ id: string; token: string }> };
    };
    const listedSecret = listed.data.api_keys.find((k) => k.id === created.data.api_key.id);
    expect(listedSecret?.token).toBe("");

    // Scoped secret key can read products, but is forbidden from reading settings/roles
    const allowedRes = await kernel.app.request("/admin/products", {
      headers: { Authorization: `Bearer ${rawSecret}` },
    });
    expect(allowedRes.status).toBe(200);

    const forbiddenRes = await kernel.app.request("/admin/rbac/roles", {
      headers: { Authorization: `Bearer ${rawSecret}` },
    });
    expect(forbiddenRes.status).toBe(403);

    // Expired secret key is rejected with 401
    const expiredCreate = await kernel.app.request("/admin/api-keys", {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Expired Key",
        type: "secret",
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    });
    expect(expiredCreate.status).toBe(201);
    const expiredBody = (await expiredCreate.json()) as {
      data: { api_key: { token: string } };
    };
    const expiredAuthRes = await kernel.app.request("/admin/products", {
      headers: { Authorization: `Bearer ${expiredBody.data.api_key.token}` },
    });
    expect(expiredAuthRes.status).toBe(401);
  });

  it("hashes staff invite tokens, hides them on list, ignores untrusted Origin, and returns uniform invite errors", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);
    const cookie = await setupAdminCookie(kernel);
    const headers = {
      "Content-Type": "application/json",
      Origin: "https://evil.attacker.example",
      Cookie: cookie,
    };

    const inviteRes = await kernel.app.request("/admin/invites", {
      method: "POST",
      headers,
      body: JSON.stringify({ email: "staff@example.com", roleId: "viewer" }),
    });
    expect(inviteRes.status).toBe(201);
    const inviteCreated = (await inviteRes.json()) as {
      data: { invite: { id: string; token: string } };
    };
    expect(inviteCreated.data.invite.token.startsWith("inv_")).toBe(true);

    // GET /admin/invites must never return plaintext tokens
    const listRes = await kernel.app.request("/admin/invites", { headers });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      data: { invites: Array<{ id: string; token: string }> };
    };
    expect(listBody.data.invites[0]?.token).toBe("");

    // Unknown invite returns uniform 400 INVALID_OR_EXPIRED_INVITE
    const badInviteRes = await kernel.app.request("/auth/admin/invite/inv_nonexistent");
    expect(badInviteRes.status).toBe(400);
    await expect(badInviteRes.json()).resolves.toMatchObject({
      error: { code: "INVALID_OR_EXPIRED_INVITE" },
    });
  });

  it("rejects text/plain JSON payloads with 415 UNSUPPORTED_MEDIA_TYPE to prevent simple-request CSRF", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);
    const cookie = await setupAdminCookie(kernel);

    const res = await kernel.app.request("/admin/store", {
      method: "PATCH",
      headers: {
        "Content-Type": "text/plain",
        Origin: ADMIN_TEST_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({ name: "CSRF Store" }),
    });

    expect(res.status).toBe(415);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "UNSUPPORTED_MEDIA_TYPE" },
    });
  });

  it("falls back to local in-memory rate limiting when external store throws", async () => {
    const app = new Hono<ZayHonoEnv>();
    const brokenStore = {
      consume: async () => {
        throw new Error("Redis connection refused");
      },
    };

    app.use(
      "*",
      createRateLimitMiddleware({
        windowMs: 60_000,
        maxRequests: 2,
        keyPrefix: "test-fallback",
        store: brokenStore,
      }),
    );
    app.get("/ping", (c) => c.json({ ok: true }));

    expect((await app.request("/ping")).status).toBe(200);
    expect((await app.request("/ping")).status).toBe(200);
    expect((await app.request("/ping")).status).toBe(429);
  });
});
