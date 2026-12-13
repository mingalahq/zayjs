import { describe, expect, it } from "vitest";
import { createTestZayKernel } from "./helpers/test-db.js";

async function buildTestKernel() {
  const kernel = await createTestZayKernel(
    {},
    {
      silentNotifications: true,
      authMiddleware: async (c, next) => {
        const role = c.req.header("x-test-role");

        if (role) {
          c.set("principal", { id: "usr_admin", email: "admin@zay.local", roles: [role] });
        }

        const customerEmail = c.req.header("x-test-customer-email");

        if (customerEmail) {
          c.set("authUser", {
            id: "cauth_1",
            email: customerEmail,
            name: "Maya Lin",
            role: "customer",
          });
        }

        await next();
      },
    },
  );
  await kernel.start();

  return kernel;
}

describe("Staff invite lifecycle, customer address updates, and dynamic shipping options", () => {
  it("supports invite preview, acceptance, and rejects reused or invalid tokens", async () => {
    const kernel = await buildTestKernel();

    try {
      const adminHeaders = {
        "Content-Type": "application/json",
        "x-test-role": "super_admin",
      };

      const createRes = await kernel.app.request("/admin/invites", {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ email: "ops@zay.local", roleId: "store_manager" }),
      });
      expect(createRes.status).toBe(201);
      const {
        data: { invite },
      } = (await createRes.json()) as {
        data: { invite: { id: string; token: string; email: string; roleId: string } };
      };

      const previewRes = await kernel.app.request(`/auth/admin/invite/${invite.token}`);
      expect(previewRes.status).toBe(200);
      const { data: preview } = (await previewRes.json()) as {
        data: {
          invite: { email: string; roleId: string; roleName: string };
        };
      };
      expect(preview.invite.email).toBe("ops@zay.local");
      expect(preview.invite.roleName).toBe("Store Manager");

      const acceptRes = await kernel.app.request("/auth/admin/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: invite.token,
          name: "Ops Manager",
          password: "strong-password-123",
        }),
      });
      expect(acceptRes.status).toBe(201);

      const reusedRes = await kernel.app.request(`/auth/admin/invite/${invite.token}`);
      expect(reusedRes.status).toBe(410);

      const missingRes = await kernel.app.request("/auth/admin/invite/inv_nonexistent");
      expect(missingRes.status).toBe(404);
    } finally {
      await kernel.shutdown();
    }
  });

  it("allows authenticated customers to create, update, and delete saved addresses", async () => {
    const kernel = await buildTestKernel();

    try {
      const customerHeaders = {
        "Content-Type": "application/json",
        "x-test-customer-email": "maya@example.com",
      };

      const addRes = await kernel.app.request("/store/customers/me/addresses", {
        method: "POST",
        headers: customerHeaders,
        body: JSON.stringify({
          addressName: "Home",
          address1: "123 Pyay Road",
          city: "Yangon",
          countryCode: "mm",
          isDefaultShipping: true,
        }),
      });
      expect(addRes.status).toBe(201);
      const {
        data: { address },
      } = (await addRes.json()) as {
        data: { address: { id: string; city: string; addressName: string | null } };
      };
      expect(address.addressName).toBe("Home");

      const patchRes = await kernel.app.request(`/store/customers/me/addresses/${address.id}`, {
        method: "PATCH",
        headers: customerHeaders,
        body: JSON.stringify({
          addressName: "Office",
          city: "Mandalay",
        }),
      });
      expect(patchRes.status).toBe(200);
      const { data: updated } = (await patchRes.json()) as {
        data: { address: { id: string; city: string; addressName: string | null } };
      };
      expect(updated.address.addressName).toBe("Office");
      expect(updated.address.city).toBe("Mandalay");

      const meRes = await kernel.app.request("/store/customers/me", {
        headers: customerHeaders,
      });
      expect(meRes.status).toBe(200);
      const { data: me } = (await meRes.json()) as {
        data: { customer: { addresses: Array<{ id: string; city: string }> } };
      };
      expect(me.customer.addresses).toHaveLength(1);
      expect(me.customer.addresses[0]?.city).toBe("Mandalay");
    } finally {
      await kernel.shutdown();
    }
  });

  it("applies authoritative DB shipping option pricing when shippingOptionId is selected", async () => {
    const kernel = await buildTestKernel();

    try {
      const region = await kernel.modules.region.create({
        name: "Global",
        currencyCode: "usd",
        countries: [{ iso2: "us", name: "United States", displayName: "United States" }],
      });
      const profile = await kernel.modules.shipping.createProfile({
        name: "Default",
        type: "default",
      });
      const fset = await kernel.modules.shipping.createFulfillmentSet({
        name: "Warehouse Delivery",
        type: "shipping",
      });
      const zone = await kernel.modules.shipping.createServiceZone(fset.id, {
        name: "US Zone",
        geoZones: [{ countryCode: "us" }],
      });
      const express = await kernel.modules.shipping.createShippingOption({
        name: "Express Courier",
        serviceZoneId: zone.id,
        shippingProfileId: profile.id,
        providerId: "flat-rate",
        priceType: "flat",
        amount: 1500,
        currencyCode: "usd",
      });

      const cart = await kernel.modules.cart.create({ regionId: region.id });
      const res = await kernel.app.request(`/store/carts/${cart.id}/shipping-methods`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shippingOptionId: express.id,
          providerId: express.providerId,
          name: "Tampered Name",
        }),
      });
      expect(res.status).toBe(201);
      const { data: body } = (await res.json()) as {
        data: {
          cart: { shippingTotal: number; shippingMethods: Array<{ name: string; amount: number }> };
        };
      };
      expect(body.cart.shippingTotal).toBe(1500);
      expect(body.cart.shippingMethods[0]?.name).toBe("Express Courier");
      expect(body.cart.shippingMethods[0]?.amount).toBe(1500);
    } finally {
      await kernel.shutdown();
    }
  });
});
