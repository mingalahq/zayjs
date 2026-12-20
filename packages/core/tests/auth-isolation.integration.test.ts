import { buildOriginUrl, PORTS } from "@zay/config";
import { afterEach, describe, expect, it } from "vitest";
import type { ZayKernel } from "#kernel/types";
import { createTestZayKernel } from "./helpers/test-db.js";

const TEST_ORIGIN = buildOriginUrl(PORTS.storefront);

function extractCookieHeader(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];

  if (raw.length > 0) {
    return raw.map((c) => c.split(";")[0]).join("; ");
  }

  const single = res.headers.get("set-cookie");

  return single ? single.split(";")[0]! : "";
}

describe("Better Auth & Admin/Store isolation integration", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("blocks unauthenticated admin requests, allows one-time admin setup, and isolates customer sessions", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    // 1. Unauthenticated access must fail with 401
    const unauthMe = await kernel.app.request("/auth/admin/me");
    expect(unauthMe.status).toBe(401);

    const unauthAdmin = await kernel.app.request("/admin/products");
    expect(unauthAdmin.status).toBe(401);

    // 2. First-time admin setup succeeds
    const setupRes = await kernel.app.request("/auth/admin/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
      },
      body: JSON.stringify({
        name: "Store Owner",
        email: "owner@example.com",
        password: "SuperSecurePassword123!",
      }),
    });
    expect([200, 201]).toContain(setupRes.status);
    const adminCookie = extractCookieHeader(setupRes);
    expect(adminCookie).not.toBe("");

    // 3. Second admin setup attempt must fail with 403 ADMIN_EXISTS
    const secondSetup = await kernel.app.request("/auth/admin/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
      },
      body: JSON.stringify({
        name: "Attacker",
        email: "attacker@example.com",
        password: "SuperSecurePassword123!",
      }),
    });
    expect(secondSetup.status).toBe(403);
    await expect(secondSetup.json()).resolves.toMatchObject({
      error: { code: "ADMIN_EXISTS" },
    });

    // 4. Authenticated admin can access /auth/admin/me and /admin/products
    const adminMe = await kernel.app.request("/auth/admin/me", {
      headers: { Cookie: adminCookie },
    });
    expect(adminMe.status).toBe(200);
    await expect(adminMe.json()).resolves.toMatchObject({
      data: { user: { email: "owner@example.com" } },
    });

    const adminProducts = await kernel.app.request("/admin/products", {
      headers: { Cookie: adminCookie },
    });
    expect(adminProducts.status).toBe(200);

    // 5. Storefront customer sign-up creates an isolated customer session
    const customerSignUp = await kernel.app.request("/auth/store/sign-up/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
      },
      body: JSON.stringify({
        name: "Alice Customer",
        email: "alice@example.com",
        password: "CustomerPassword123!",
      }),
    });
    expect([200, 201]).toContain(customerSignUp.status);
    const customerCookie = extractCookieHeader(customerSignUp);
    expect(customerCookie).not.toBe("");

    // Customer cookie MUST NOT grant admin access
    const customerToAdminMe = await kernel.app.request("/auth/admin/me", {
      headers: { Cookie: customerCookie },
    });
    expect([401, 403]).toContain(customerToAdminMe.status);

    const customerToAdminProducts = await kernel.app.request("/admin/products", {
      headers: { Cookie: customerCookie },
    });
    expect([401, 403]).toContain(customerToAdminProducts.status);
  });

  it("sets cross-site session cookies to SameSite=None and Secure in production", async () => {
    const originalEnv = {
      nodeEnv: process.env.NODE_ENV,
      authSecret: process.env.AUTH_SECRET,
      authUrl: process.env.AUTH_URL,
      corsOrigins: process.env.CORS_ORIGINS,
      databaseUrl: process.env.DATABASE_URL,
    };

    process.env.NODE_ENV = "production";
    process.env.AUTH_SECRET = "integration-test-auth-secret-at-least-32-characters";
    process.env.AUTH_URL = "https://api.example.com";
    process.env.CORS_ORIGINS = "https://admin.example.com";
    process.env.DATABASE_URL = "postgres://zay:zay@localhost:5432/zay_prod_test";

    let kernel: Awaited<ReturnType<typeof createTestZayKernel>>;

    try {
      kernel = await createTestZayKernel();
      kernels.push(kernel);
    } finally {
      if (originalEnv.nodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = originalEnv.nodeEnv;
      }

      if (originalEnv.authSecret === undefined) {
        delete process.env.AUTH_SECRET;
      } else {
        process.env.AUTH_SECRET = originalEnv.authSecret;
      }

      if (originalEnv.authUrl === undefined) {
        delete process.env.AUTH_URL;
      } else {
        process.env.AUTH_URL = originalEnv.authUrl;
      }

      if (originalEnv.corsOrigins === undefined) {
        delete process.env.CORS_ORIGINS;
      } else {
        process.env.CORS_ORIGINS = originalEnv.corsOrigins;
      }

      if (originalEnv.databaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalEnv.databaseUrl;
      }
    }

    const setupRes = await kernel.app.request("/auth/admin/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://admin.example.com",
      },
      body: JSON.stringify({
        name: "Production Cookie Test",
        email: "production-cookie@example.com",
        password: "SuperSecurePassword123!",
      }),
    });

    expect([200, 201]).toContain(setupRes.status);
    const cookieHeaders = setupRes.headers.getSetCookie?.() ?? [
      setupRes.headers.get("set-cookie") ?? "",
    ];
    expect(cookieHeaders.length).toBeGreaterThan(0);

    for (const cookie of cookieHeaders) {
      expect(cookie).toMatch(/;\s*SameSite=None/i);
      expect(cookie).toMatch(/;\s*Secure(?:;|$)/i);
    }
  });

  it("serializes concurrent POST /auth/admin/setup requests so only one super_admin is created", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const [firstRes, secondRes] = await Promise.all([
      kernel.app.request("/auth/admin/setup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: TEST_ORIGIN,
        },
        body: JSON.stringify({
          name: "First Admin",
          email: "first-admin@example.com",
          password: "SuperSecurePassword123!",
        }),
      }),
      kernel.app.request("/auth/admin/setup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: TEST_ORIGIN,
        },
        body: JSON.stringify({
          name: "Second Admin",
          email: "second-admin@example.com",
          password: "SuperSecurePassword123!",
        }),
      }),
    ]);

    const statuses = [firstRes.status, secondRes.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(201);
    expect([403, 409]).toContain(statuses[1]);

    const staff = await kernel.modules.users.listUsers();
    expect(staff.length).toBe(1);
  });
});
