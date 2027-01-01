import { buildOriginUrl, PORTS } from "@zay/config";
import {
  apiKeySalesChannelLink,
  PostgresRbacRepository,
  PostgresUserInviteRepository,
  PostgresWebhookRepository,
  variantPriceSetLink,
} from "@zay/db/internal";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveAdminRoles } from "#auth/routes";
import { BadRequestError } from "#http/utils";
import { validateModuleSqlScope } from "#kernel/module-db-guard";
import { applyModuleMigrations } from "#kernel/module-migrations";
import type { ZayKernel } from "#kernel/types";
import { createTestDbClient, createTestZayKernel } from "./helpers/test-db.js";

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
      name: "DB Integrity Admin",
      email: "db-integrity@example.com",
      password: "SuperSecurePassword123!",
    }),
  });

  expect(res.status).toBe(201);
  return extractCookieHeader(res);
}

describe("Area 3: Database & Data Integrity hardening", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("DB-01: stripping all staff roles sets role=revoked so resolveAdminRoles never resurrects super_admin", async () => {
    const dbClient = await createTestDbClient();
    const kernel = await createTestZayKernel({}, { dbClient });
    kernels.push(kernel);

    try {
      const created = await kernel.modules.users.createInvite(
        { email: "stripped@example.com", roleId: "super_admin" },
        "admin",
      );
      const accepted = await kernel.modules.users.acceptInvite({
        token: created.token,
        name: "Stripped Admin",
        password: "StrongPassword123!",
      });

      const userInviteRepo = new PostgresUserInviteRepository(dbClient.db);
      const updated = await userInviteRepo.updateUserRoles(accepted.user.id, []);
      expect(updated?.role).toBe("revoked");
      expect(updated?.roles).toEqual([]);

      const rbacRepo = new PostgresRbacRepository(dbClient.db);
      const resolved = await resolveAdminRoles(rbacRepo, accepted.user.id, updated?.role);
      expect(resolved).toEqual([]);
    } finally {
      await dbClient.close();
    }
  });

  it("DB-02 & DB-11: concurrent addLineItem merges atomically and concurrent completeCart creates only one order", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });
    const product = await kernel.modules.product.create({
      title: "Atomic Tee",
      handle: "atomic-tee",
      status: "published",
      variants: [{ title: "M", sku: "ATOM-M", manageInventory: false }],
    });
    const variant = product.variants[0]!;
    const priceSet = await kernel.modules.pricing.createPriceSet([
      { amount: 2500, currencyCode: "usd" },
    ]);
    await kernel.linkRegistry.createLink(variantPriceSetLink, variant.id, priceSet.id);
    const cart = await kernel.modules.cart.create({
      regionId: region.id,
      email: "buyer@example.com",
    });

    // DB-11: concurrent addLineItem merges into 1 row with summed quantity
    await Promise.all([
      kernel.modules.cart.addLineItem(cart.id, { variantId: variant.id, quantity: 2 }),
      kernel.modules.cart.addLineItem(cart.id, { variantId: variant.id, quantity: 3 }),
    ]);
    const refreshed = await kernel.modules.cart.retrieve(cart.id);
    expect(refreshed?.items).toHaveLength(1);
    expect(refreshed?.items[0]?.quantity).toBe(5);

    // DB-02: concurrent POST /store/carts/:id/complete must produce exactly 1 order
    const [resA, resB] = await Promise.all([
      kernel.app.request(`/store/carts/${cart.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      kernel.app.request(`/store/carts/${cart.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 400]);
  });

  it("DB-03: concurrent refundPayment reserves balance before calling external PSP and reverts on PSP failure", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const provider = kernel.providers.get("payment", "manual");
    const refundSpy = vi.spyOn(provider, "refund");

    const { payment } = await kernel.modules.payment.authorizeCollection({
      amount: 5000,
      currencyCode: "usd",
      referenceId: "ord_race_test",
      providerId: "manual",
    });
    await kernel.modules.payment.capturePayment(payment.id, 5000);

    // Fire two concurrent 4000 refunds against a 5000 captured payment: only 1 may hit the PSP
    const outcomes = await Promise.allSettled([
      kernel.modules.payment.refundPayment(payment.id, 4000, "first"),
      kernel.modules.payment.refundPayment(payment.id, 4000, "second"),
    ]);

    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((o) => o.status === "rejected")).toHaveLength(1);
    expect(refundSpy).toHaveBeenCalledTimes(1);

    // Definitive 4xx PSP rejection reverts the reserved balance cleanly
    refundSpy.mockRejectedValueOnce(new BadRequestError("Card refund rejected"));
    await expect(
      kernel.modules.payment.refundPayment(payment.id, 1000, "definitive-fail"),
    ).rejects.toThrow("Card refund rejected");

    const afterDefinitiveFailure = await kernel.modules.payment.findPaymentById(payment.id);
    expect(afterDefinitiveFailure?.refundedAmount).toBe(4000);

    // Ambiguous network/timeout failure keeps balance reserved to prevent double refunds
    refundSpy.mockRejectedValueOnce(new Error("PSP gateway timeout"));
    await expect(kernel.modules.payment.refundPayment(payment.id, 1000, "fail")).rejects.toThrow(
      "PSP gateway timeout",
    );

    const afterAmbiguousFailure = await kernel.modules.payment.findPaymentById(payment.id);
    expect(afterAmbiguousFailure?.refundedAmount).toBe(5000);
    refundSpy.mockRestore();
  });

  it("DB-04 & DB-08: applyModuleMigrations enforces SQL scope and validateModuleSqlScope blocks PostgreSQL bypasses", async () => {
    const dbClient = await createTestDbClient();

    try {
      await expect(
        applyModuleMigrations(dbClient, [
          {
            moduleName: "rogue-mod",
            migrations: [
              {
                id: "001_rogue",
                upSql: "DROP TABLE auth_user;",
              },
            ],
          },
        ]),
      ).rejects.toThrow(/outside module ownership/i);

      const scope = {
        moduleName: "loyalty",
        tablePrefix: "mod_loyalty_",
        ownedTables: ["mod_loyalty_points"],
        readAccess: [],
        trustLevel: "scoped" as const,
      };

      expect(() => validateModuleSqlScope("TABLE auth_user", scope)).toThrow(/denied/i);
      expect(() =>
        validateModuleSqlScope("DELETE FROM mod_loyalty_points USING auth_user", scope),
      ).toThrow(/denied/i);
      expect(() =>
        validateModuleSqlScope("CREATE FUNCTION evil() RETURNS void AS $$ $$ LANGUAGE sql", scope),
      ).toThrow(/forbidden/i);
      expect(() => validateModuleSqlScope("SELECT pg_read_file('/etc/passwd')", scope)).toThrow(
        /forbidden/i,
      );
    } finally {
      await dbClient.close();
    }
  });

  it("DB-05: storefront /store/carts/:id enforces salesChannelId isolation and customerId ownership", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });
    const chA = await kernel.modules.salesChannel.create({ name: "Channel A" });
    const chB = await kernel.modules.salesChannel.create({ name: "Channel B" });
    const pkA = await kernel.modules.platform.createApiKey({ title: "PK A", type: "publishable" });
    await kernel.linkRegistry.createLink(apiKeySalesChannelLink, pkA.id, chA.id);

    const cartInB = await kernel.modules.cart.create({
      regionId: region.id,
      salesChannelId: chB.id,
      email: "b@example.com",
    });

    // PK scoped to Channel A cannot read or mutate a cart in Channel B
    const crossChannelRes = await kernel.app.request(`/store/carts/${cartInB.id}`, {
      headers: { "x-publishable-api-key": pkA.token },
    });
    expect(crossChannelRes.status).toBe(404);

    // Cart owned by a customer cannot be read anonymously
    const ownedCart = await kernel.modules.cart.create({
      regionId: region.id,
      salesChannelId: chA.id,
      customerId: "cus_owner_1",
      email: "owner@example.com",
    });
    const anonOwnedRes = await kernel.app.request(`/store/carts/${ownedCart.id}`, {
      headers: { "x-publishable-api-key": pkA.token },
    });
    expect(anonOwnedRes.status).toBe(404);
  });

  it("DB-06, DB-07, DB-17 & DB-18: invite hash bypass blocked, webhook secret encrypted & uncached, audit_log immutable in DB", async () => {
    const dbClient = await createTestDbClient();
    const kernel = await createTestZayKernel({}, { dbClient });
    kernels.push(kernel);

    try {
      const cookie = await setupAdminCookie(kernel);

      // DB-06: passing stored sha256:... hash directly as invite token is rejected
      const invite = await kernel.modules.users.createInvite(
        { email: "invitee@example.com", roleId: "viewer" },
        "admin",
      );
      const rawInviteRow = await dbClient.pool.query(
        `SELECT token FROM staff_invite WHERE id = $1`,
        [invite.id],
      );
      const storedHash = (rawInviteRow.rows[0] as { token: string }).token;
      expect(storedHash.startsWith("sha256:")).toBe(true);
      expect(await kernel.modules.users.findInviteByToken(storedHash)).toBeNull();
      expect(await kernel.modules.users.findInviteByToken(invite.token)).not.toBeNull();

      // DB-07 & DB-18: POST /admin/webhooks is not cached in idempotency_key and secret is encrypted at rest
      const whRes = await kernel.app.request("/admin/webhooks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ADMIN_ORIGIN,
          Cookie: cookie,
          "Idempotency-Key": "wh-secret-test-key",
        },
        body: JSON.stringify({
          url: "https://hooks.zay.test/events",
          events: ["order.placed"],
        }),
      });
      expect(whRes.status).toBe(201);
      const whBody = (await whRes.json()) as {
        data: { webhook: { id: string; secret: string } };
      };
      expect(whBody.data.webhook.secret.startsWith("whsec_")).toBe(true);

      const idemRows = await dbClient.pool.query(
        `SELECT key FROM idempotency_key WHERE path = '/admin/webhooks'`,
      );
      expect(idemRows.rows).toHaveLength(0);

      const rawWhRow = await dbClient.pool.query(
        `SELECT secret FROM webhook_endpoint WHERE id = $1`,
        [whBody.data.webhook.id],
      );
      const storedSecret = (rawWhRow.rows[0] as { secret: string }).secret;
      expect(storedSecret.startsWith("enc:v1:")).toBe(true);
      expect(storedSecret).not.toContain(whBody.data.webhook.secret);

      // Decryption round-trip via repository returns original plaintext secret
      const whRepo = new PostgresWebhookRepository(dbClient.db);
      const decrypted = await whRepo.listActiveForEvent("order.placed");
      expect(decrypted[0]?.secret).toBe(whBody.data.webhook.secret);

      // DB-17: PostgreSQL trigger blocks UPDATE and DELETE on audit_log
      const auditRows = await dbClient.pool.query(`SELECT id FROM audit_log LIMIT 1`);
      const auditId = (auditRows.rows[0] as { id: string }).id;
      expect(auditId).toBeTruthy();

      await expect(
        dbClient.pool.query(`UPDATE audit_log SET action = 'tampered' WHERE id = $1`, [auditId]),
      ).rejects.toThrow(/append-only/i);

      await expect(
        dbClient.pool.query(`DELETE FROM audit_log WHERE id = $1`, [auditId]),
      ).rejects.toThrow(/append-only/i);
    } finally {
      await dbClient.close();
    }
  });
});
