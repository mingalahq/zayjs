import { buildOriginUrl, PORTS } from "@zay/config";
import type { AuditLogDTO } from "@zay/types";
import { afterEach, describe, expect, it } from "vitest";
import type { ZayKernel } from "#kernel/types";
import { computeFieldDiff } from "#modules/platform/audit-log-service";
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

async function setupAdminCookie(kernel: ZayKernel): Promise<string> {
  const res = await kernel.app.request("/auth/admin/setup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: TEST_ORIGIN,
    },
    body: JSON.stringify({
      name: "Audit Admin",
      email: "audit-admin@example.com",
      password: "SuperSecurePassword123!",
    }),
  });

  expect(res.status).toBe(201);
  return extractCookieHeader(res);
}

async function readJson<T>(res: Response): Promise<T> {
  const json = (await res.json()) as { data?: T } & T;
  return (json.data ?? json) as T;
}

describe("Staff Audit Log", () => {
  const kernels: ZayKernel[] = [];

  afterEach(async () => {
    while (kernels.length > 0) {
      await kernels.pop()?.shutdown();
    }
  });

  it("computeFieldDiff omits unchanged keys and redacts sensitive fields", () => {
    const diff = computeFieldDiff(
      {
        name: "Old Store",
        token: "sk_zay_oldsecret",
        unchanged: true,
        updatedAt: "2026-01-01T00:00:00Z",
      },
      {
        name: "New Store",
        token: "sk_zay_newsecret",
        unchanged: true,
        updatedAt: "2026-01-02T00:00:00Z",
      },
      { metadata: { apiKey: "secret-123", note: "rotated" } },
    );

    expect(diff.changes).toEqual({
      name: { from: "Old Store", to: "New Store" },
      token: { from: "[REDACTED]", to: "[REDACTED]" },
    });
    expect(diff.metadata).toEqual({
      apiKey: "[REDACTED]",
      note: "rotated",
    });
  });

  it("persists and filters audit logs for store settings, roles, API keys, and prices", async () => {
    const kernel = await createTestZayKernel();
    kernels.push(kernel);
    const cookie = await setupAdminCookie(kernel);
    const authHeaders = {
      "Content-Type": "application/json",
      Origin: TEST_ORIGIN,
      Cookie: cookie,
    };

    // 1. Store settings update
    const storePatch = await kernel.app.request("/admin/store", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ name: "Yangon Flagship Store" }),
    });
    expect(storePatch.status).toBe(200);
    const { store } = await readJson<{ store: { id: string } }>(storePatch);

    // 2. Role create + update + delete
    const roleCreate = await kernel.app.request("/admin/rbac/roles", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Catalog Editor",
        description: "Can edit catalog",
        permissions: ["products:read"],
      }),
    });
    expect(roleCreate.status).toBe(201);
    const { role } = await readJson<{ role: { id: string } }>(roleCreate);

    const roleUpdate = await kernel.app.request(`/admin/rbac/roles/${role.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ permissions: ["products:read", "products:write"] }),
    });
    expect(roleUpdate.status).toBe(200);

    const roleInvalid = await kernel.app.request(`/admin/rbac/roles/${role.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ permissions: ["nonsense"] }),
    });
    expect(roleInvalid.status).toBe(400);

    const roleDelete = await kernel.app.request(`/admin/rbac/roles/${role.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    expect(roleDelete.status).toBe(200);

    // 3. API key create + revoke (must never leak raw token)
    const keyCreate = await kernel.app.request("/admin/api-keys", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ title: "Mobile App Key", type: "publishable" }),
    });
    expect(keyCreate.status).toBe(201);
    const { api_key } = await readJson<{ api_key: { id: string; token: string } }>(keyCreate);

    const keyRevoke = await kernel.app.request(`/admin/api-keys/${api_key.id}/revoke`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(keyRevoke.status).toBe(200);

    // 4. Price list create + update
    const plCreate = await kernel.app.request("/admin/price-lists", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ title: "Holiday Sale", type: "sale", status: "draft" }),
    });
    expect(plCreate.status).toBe(201);
    const { price_list } = await readJson<{ price_list: { id: string } }>(plCreate);

    const plPatch = await kernel.app.request(`/admin/price-lists/${price_list.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "active" }),
    });
    expect(plPatch.status).toBe(200);

    const plInverted = await kernel.app.request(`/admin/price-lists/${price_list.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        startsAt: "2026-02-01T00:00:00.000Z",
        endsAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    expect(plInverted.status).toBe(400);

    const sendPromotion = (method: string, path: string, body: unknown) =>
      kernel.app.request(`/admin/promotions${path}`, {
        method,
        headers: authHeaders,
        body: JSON.stringify(body),
      });
    const noCurrency = await sendPromotion("POST", "", {
      code: "FLAT500",
      valueType: "fixed",
      value: 500,
    });
    expect(noCurrency.status).toBe(400);

    const promoCreate = await sendPromotion("POST", "", {
      code: "SAVE10",
      valueType: "percentage",
      value: 10,
    });
    expect(promoCreate.status).toBe(201);
    const { promotion } = await readJson<{ promotion: { id: string } }>(promoCreate);
    const tooHigh = await sendPromotion("PATCH", `/${promotion.id}`, { value: 150 });
    expect(tooHigh.status).toBe(400);
    expect(((await tooHigh.json()) as { error: { code: string } }).error.code).toBe(
      "VALIDATION_ERROR",
    );

    // 5. Verify filtered audit log queries
    const storeLogsRes = await kernel.app.request(
      `/admin/audit-logs?resource_type=store&resource_id=${store.id}`,
      { headers: authHeaders },
    );
    expect(storeLogsRes.status).toBe(200);
    const storeLogs = await readJson<{
      audit_logs: AuditLogDTO[];
      count: number;
    }>(storeLogsRes);
    expect(storeLogs.count).toBe(1);
    expect(storeLogs.audit_logs[0]).toMatchObject({
      action: "store.updated",
      actorEmail: "audit-admin@example.com",
      resourceType: "store",
      resourceId: store.id,
    });
    expect(storeLogs.audit_logs[0]?.diff?.changes?.name?.to).toBe("Yangon Flagship Store");

    const roleLogsRes = await kernel.app.request("/admin/audit-logs?resource_type=role", {
      headers: authHeaders,
    });
    expect(roleLogsRes.status).toBe(200);
    const roleLogs = await readJson<{ audit_logs: AuditLogDTO[]; count: number }>(roleLogsRes);
    expect(roleLogs.count).toBe(3);
    expect(roleLogs.audit_logs.map((l) => l.action)).toEqual([
      "role.deleted",
      "role.updated",
      "role.created",
    ]);

    const keyLogsRes = await kernel.app.request(
      `/admin/audit-logs?resource_type=api_key&resource_id=${api_key.id}`,
      { headers: authHeaders },
    );
    expect(keyLogsRes.status).toBe(200);
    const keyLogs = await readJson<{ audit_logs: AuditLogDTO[]; count: number }>(keyLogsRes);
    expect(keyLogs.count).toBe(2);
    expect(JSON.stringify(keyLogs.audit_logs)).not.toContain(api_key.token);

    const plLogsRes = await kernel.app.request(
      `/admin/audit-logs?resource_type=price_list&resource_id=${price_list.id}`,
      { headers: authHeaders },
    );
    expect(plLogsRes.status).toBe(200);
    const plLogs = await readJson<{ audit_logs: AuditLogDTO[]; count: number }>(plLogsRes);
    expect(plLogs.count).toBe(2);
    expect(plLogs.audit_logs[0]?.action).toBe("price_list.updated");
    expect(plLogs.audit_logs[0]?.diff?.changes?.status).toEqual({ from: "draft", to: "active" });
  });
});
