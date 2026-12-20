import { buildOriginUrl, PORTS } from "@zay/config";
import { apiKeySalesChannelLink } from "@zay/db/internal";
import { boundedMetadataSchema, safeMediaUrlSchema } from "@zay/types";
import { afterEach, describe, expect, it } from "vitest";
import { projectFields } from "#http/cache";
import { validateModuleSqlScope } from "#kernel/module-db-guard";
import type { ZayKernel } from "#kernel/types";
import { createTestZayKernel } from "./helpers/test-db.js";

const ADMIN_ORIGIN = buildOriginUrl(PORTS.admin);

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
      Origin: ADMIN_ORIGIN,
    },
    body: JSON.stringify({
      name: "HTTP Sec Admin",
      email: "http-sec@example.com",
      password: "SuperSecurePassword123!",
    }),
  });

  expect(res.status).toBe(201);
  return extractCookieHeader(res);
}

describe("Area 2: API & HTTP Security hardening", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("blocks cross-site cookie-authenticated mutations (CSRF) and omitted Content-Type (415)", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);
    const cookie = await setupAdminCookie(kernel);

    // 1. Cross-site Origin on cookie-authenticated empty-body POST is blocked
    const badOriginRes = await kernel.app.request("/admin/outbox/flush", {
      method: "POST",
      headers: {
        Origin: "https://evil.attacker.example",
        Cookie: cookie,
      },
    });
    expect(badOriginRes.status).toBe(403);
    await expect(badOriginRes.json()).resolves.toMatchObject({
      error: { code: "CSRF_ORIGIN_REJECTED" },
    });

    // 2. Sec-Fetch-Site: cross-site without allowlisted Origin is blocked
    const crossSiteFetchRes = await kernel.app.request("/admin/outbox/flush", {
      method: "POST",
      headers: {
        "Sec-Fetch-Site": "cross-site",
        Cookie: cookie,
      },
    });
    expect(crossSiteFetchRes.status).toBe(403);

    // 3. Omitted Content-Type on non-empty JSON body returns 415
    const noContentTypeRes = await kernel.app.request("/admin/store", {
      method: "PATCH",
      headers: {
        Origin: ADMIN_ORIGIN,
        Cookie: cookie,
      },
      body: JSON.stringify({ name: "No Header Store" }),
    });
    expect(noContentTypeRes.status).toBe(415);
    await expect(noContentTypeRes.json()).resolves.toMatchObject({
      error: { code: "UNSUPPORTED_MEDIA_TYPE" },
    });

    // 4. Security headers include CSP and Permissions-Policy
    const healthRes = await kernel.app.request("/health");
    expect(healthRes.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(healthRes.headers.get("permissions-policy")).toContain("camera=()");
  });

  it("strips client-supplied customerId on public carts and enforces publishable-key salesChannelId scope", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const region = await kernel.modules.region.create({
      name: "Myanmar",
      currencyCode: "mmk",
      countries: [{ iso2: "mm", name: "Myanmar" }],
    });
    const channelA = await kernel.modules.salesChannel.create({ name: "Channel A" });
    const channelB = await kernel.modules.salesChannel.create({ name: "Channel B" });
    const pubKey = await kernel.modules.platform.createApiKey({
      title: "Scoped Key",
      type: "publishable",
    });
    await kernel.linkRegistry.createLink(apiKeySalesChannelLink, pubKey.id, channelA.id);

    // Attempting to assign victim customerId is stripped; salesChannelId defaults to channelA
    const createRes = await kernel.app.request("/store/carts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": pubKey.token,
      },
      body: JSON.stringify({
        regionId: region.id,
        customerId: "cus_victim_123",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      data: { cart: { id: string; customerId: string | null; salesChannelId: string | null } };
    };
    expect(created.data.cart.customerId).toBeNull();
    expect(created.data.cart.salesChannelId).toBe(channelA.id);

    // Attempting to inject customerId on PATCH /store/carts/:id is also stripped
    const patchRes = await kernel.app.request(`/store/carts/${created.data.cart.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": pubKey.token,
      },
      body: JSON.stringify({
        email: "shopper@example.com",
        customerId: "cus_victim_456",
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      data: { cart: { customerId: string | null; email: string | null } };
    };
    expect(patched.data.cart.customerId).toBeNull();
    expect(patched.data.cart.email).toBe("shopper@example.com");

    // Out-of-scope salesChannelId is rejected with 403
    const badChannelRes = await kernel.app.request("/store/carts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": pubKey.token,
      },
      body: JSON.stringify({
        regionId: region.id,
        salesChannelId: channelB.id,
      }),
    });
    expect(badChannelRes.status).toBe(403);
  });

  it("blocks comma-separated FROM clause bypass in validateModuleSqlScope", () => {
    const scope = {
      moduleName: "loyalty",
      tablePrefix: "mod_loyalty_",
      ownedTables: ["mod_loyalty_points"],
      trustLevel: "scoped" as const,
      readAccess: [],
    };

    expect(() =>
      validateModuleSqlScope(
        "SELECT * FROM mod_loyalty_points p, auth_user u WHERE p.id = u.id",
        scope,
      ),
    ).toThrow(/auth_user/);

    expect(() =>
      validateModuleSqlScope("SELECT * FROM mod_loyalty_points WHERE id = $1", scope),
    ).not.toThrow();
  });

  it("blocks prototype keys in projectFields, unsafe media URLs, and unbounded metadata", () => {
    const projected = projectFields(
      [{ id: "prod_1", title: "Tea" }],
      "id,__proto__,constructor,prototype,toString",
    );
    expect(Object.keys(projected[0]!)).toEqual(["id"]);

    expect(safeMediaUrlSchema.safeParse("https://cdn.example.com/a.png").success).toBe(true);
    expect(safeMediaUrlSchema.safeParse("/uploads/products/a.png").success).toBe(true);
    expect(safeMediaUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(safeMediaUrlSchema.safeParse("data:text/html,<script>alert(1)</script>").success).toBe(
      false,
    );

    const tooManyKeys = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, i]));
    expect(boundedMetadataSchema.safeParse(tooManyKeys).success).toBe(false);
    expect(boundedMetadataSchema.safeParse({ a: { b: { c: { d: { e: 1 } } } } }).success).toBe(
      false,
    );
    expect(boundedMetadataSchema.safeParse({ source: "web", note: "gift" }).success).toBe(true);
  });
});
