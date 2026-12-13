import type { MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";
import type { ZayHonoEnv } from "../src/index.js";
import { createTestZayKernel } from "./helpers/test-db.js";

const adminTestAuth: MiddlewareHandler<ZayHonoEnv> = async (c, next) => {
  const role = c.req.header("x-test-role");

  if (role && !c.get("principal")) {
    c.set("principal", {
      id: `usr_${role}`,
      email: `${role}@zay.test`,
      roles: [role],
    });
  }

  await next();
};

describe("Operations (Staff Invites, Tax Regions, Shipping Zones)", () => {
  it("invites staff, accepts invite into RBAC-roled user, and updates user roles", async () => {
    const kernel = await createTestZayKernel(
      {},
      { silentNotifications: true, authMiddleware: adminTestAuth },
    );

    const invRes = await kernel.app.request("/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        email: "ops@zay.test",
        roleId: "fulfillment_staff",
      }),
    });
    expect(invRes.status).toBe(201);
    const {
      data: { invite },
    } = (await invRes.json()) as {
      data: { invite: { id: string; token: string; roleId: string } };
    };
    expect(invite.token).toMatch(/^inv_/);

    const acceptRes = await kernel.app.request("/auth/accept-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: invite.token,
        name: "Ops Lead",
        password: "Password123!",
      }),
    });
    expect(acceptRes.status).toBe(201);
    const { user } = (await acceptRes.json()) as {
      user: { id: string; email: string; roles: string[] };
    };
    expect(user.email).toBe("ops@zay.test");
    expect(user.roles).toEqual(["fulfillment_staff"]);

    // Reusing invite fails cleanly
    const replayRes = await kernel.app.request("/auth/accept-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: invite.token,
        name: "Duplicate",
        password: "Password123!",
      }),
    });
    expect(replayRes.status).toBe(400);

    // Promote to multi-role via PATCH /admin/users/:id/roles
    const roleRes = await kernel.app.request(`/admin/users/${user.id}/roles`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ roleIds: ["store_manager", "fulfillment_staff"] }),
    });
    expect(roleRes.status).toBe(200);
    const { data: updated } = (await roleRes.json()) as { data: { user: { roles: string[] } } };
    expect(updated.user.roles).toEqual(["store_manager", "fulfillment_staff"]);
  });

  it("calculates regional taxes with product override rates and falls back cleanly", async () => {
    const kernel = await createTestZayKernel(
      {},
      { silentNotifications: true, authMiddleware: adminTestAuth },
    );

    const regRes = await kernel.app.request("/admin/tax-regions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        countryCode: "mm",
        defaultRate: 5,
        isTaxInclusive: false,
      }),
    });
    expect(regRes.status).toBe(201);
    const {
      data: { tax_region },
    } = (await regRes.json()) as { data: { tax_region: { id: string } } };

    // Add 0% zero-rated override for a specific product
    const rateRes = await kernel.app.request(`/admin/tax-regions/${tax_region.id}/rates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        name: "Zero-Rated Essentials",
        rate: 0,
        rules: [{ reference: "product", referenceId: "item_exempt" }],
      }),
    });
    expect(rateRes.status).toBe(201);

    const taxProvider = kernel.providers.get("tax");
    const calc = await taxProvider.calculateTaxLines({
      currencyCode: "mmk",
      countryCode: "mm",
      items: [
        { id: "item_std", amount: 10000, quantity: 1 },
        { id: "item_exempt", amount: 20000, quantity: 1 },
      ],
      shippingAmount: 2000,
    });

    // 5% on 10,000 = 500; 0% on 20,000 = 0; 5% on 2,000 shipping = 100 -> 600 total
    expect(calc.lines[0]?.amount).toBe(500);
    expect(calc.lines[1]?.amount).toBe(0);
    expect(calc.shippingTaxAmount).toBe(100);
    expect(calc.totalTaxAmount).toBe(600);
  });

  it("quotes dynamic store shipping options from configured fulfillment sets and service zones", async () => {
    const kernel = await createTestZayKernel(
      {},
      { silentNotifications: true, authMiddleware: adminTestAuth },
    );

    const region = await kernel.modules.region.create({
      name: "Myanmar",
      currencyCode: "mmk",
      countries: [{ iso2: "mm", name: "Myanmar" }],
    });

    const fsetRes = await kernel.app.request("/admin/fulfillment-sets", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ name: "Yangon Hub", type: "shipping" }),
    });
    expect(fsetRes.status).toBe(201);
    const {
      data: { fulfillment_set },
    } = (await fsetRes.json()) as {
      data: { fulfillment_set: { id: string } };
    };

    const zoneRes = await kernel.app.request(
      `/admin/fulfillment-sets/${fulfillment_set.id}/service-zones`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
        body: JSON.stringify({
          name: "Domestic MM",
          geoZones: [{ type: "country", countryCode: "mm" }],
        }),
      },
    );
    expect(zoneRes.status).toBe(201);
    const {
      data: { service_zone },
    } = (await zoneRes.json()) as {
      data: { service_zone: { id: string } };
    };

    const optRes = await kernel.app.request("/admin/shipping-options", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        serviceZoneId: service_zone.id,
        name: "Same-Day Yangon Express",
        amount: 3500,
        currencyCode: "mmk",
      }),
    });
    expect(optRes.status).toBe(201);

    const storeQuoteRes = await kernel.app.request(
      `/store/shipping-options?region_id=${region.id}`,
    );
    expect(storeQuoteRes.status).toBe(200);
    const { data: quoteBody } = (await storeQuoteRes.json()) as {
      data: { shipping_options: Array<{ name: string; amount: number; currencyCode: string }> };
    };
    expect(quoteBody.shipping_options).toHaveLength(1);
    expect(quoteBody.shipping_options[0]?.name).toBe("Same-Day Yangon Express");
    expect(quoteBody.shipping_options[0]?.amount).toBe(3500);
  });
});
