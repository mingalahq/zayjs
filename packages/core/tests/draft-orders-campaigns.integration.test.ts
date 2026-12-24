import type { MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";
import type { ZayHonoEnv } from "../src/index.js";
import { createTestZayKernel } from "./helpers/test-db.js";

const adminAuth: MiddlewareHandler<ZayHonoEnv> = async (c, next) => {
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

describe("Catalog Extensions, Campaigns, Draft Orders & Order Edits", () => {
  it("M3: manages product types, tags, multi-image gallery, CSV import/export, and campaigns", async () => {
    const kernel = await createTestZayKernel(
      {},
      { silentNotifications: true, authMiddleware: adminAuth },
    );

    const typeRes = await kernel.app.request("/admin/product-types", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ value: "Apparel" }),
    });
    expect(typeRes.status).toBe(201);

    const tagRes = await kernel.app.request("/admin/product-tags", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ value: "Organic" }),
    });
    expect(tagRes.status).toBe(201);
    const {
      data: { product_tag },
    } = (await tagRes.json()) as {
      data: { product_tag: { id: string } };
    };

    // CSV Import -> Export roundtrip
    const csvRes = await kernel.app.request("/admin/products/import/csv", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        currencyCode: "usd",
        csv: [
          "title,handle,status,variant_title,sku,price",
          "Linen Shirt,linen-shirt,published,M / White,LIN-M-WHT,4500",
        ].join("\n"),
      }),
    });
    expect(csvRes.status).toBe(201);
    const { data: csvBody } = (await csvRes.json()) as {
      data: {
        importedCount: number;
        productIds: string[];
      };
    };
    expect(csvBody.importedCount).toBe(1);
    const productId = csvBody.productIds[0]!;

    // Attach gallery image + tag
    const imgRes = await kernel.app.request(`/admin/products/${productId}/images`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ url: "https://cdn.zay.test/linen-1.jpg", alt: "Front" }),
    });
    expect(imgRes.status).toBe(201);

    const assignTags = await kernel.app.request(`/admin/products/${productId}/tags`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ tagIds: [product_tag.id] }),
    });
    expect(assignTags.status).toBe(200);

    const exportRes = await kernel.app.request("/admin/products/export/csv", {
      headers: { "x-test-role": "super_admin" },
    });
    expect(exportRes.status).toBe(200);
    const csvText = await exportRes.text();
    expect(csvText).toContain("Linen Shirt");
    expect(csvText).toContain("LIN-M-WHT");

    // Campaign + Promotion Rule
    const campRes = await kernel.app.request("/admin/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        name: "Holiday Sale",
        campaignIdentifier: "holiday-2026",
        budgetType: "usage",
        budgetLimit: 100,
      }),
    });
    expect(campRes.status).toBe(201);

    const secondCampaignRes = await kernel.app.request("/admin/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        name: "Black Friday",
        campaignIdentifier: "black-friday-2026",
        budgetType: "usage",
        budgetLimit: 50,
      }),
    });
    expect(secondCampaignRes.status).toBe(201);

    const sortedCampaignsRes = await kernel.app.request(
      "/admin/campaigns?sort=name&direction=asc",
      { headers: { "x-test-role": "super_admin" } },
    );
    expect(sortedCampaignsRes.status).toBe(200);
    const { data: sortedCampaigns } = (await sortedCampaignsRes.json()) as {
      data: { campaigns: Array<{ name: string }>; count: number };
    };
    expect(sortedCampaigns.count).toBe(2);
    expect(sortedCampaigns.campaigns.map((campaign) => campaign.name)).toEqual([
      "Black Friday",
      "Holiday Sale",
    ]);

    const searchedCampaignsRes = await kernel.app.request("/admin/campaigns?q=holiday-2026", {
      headers: { "x-test-role": "super_admin" },
    });
    expect(searchedCampaignsRes.status).toBe(200);
    const { data: searchedCampaigns } = (await searchedCampaignsRes.json()) as {
      data: { campaigns: Array<{ campaignIdentifier: string }>; count: number };
    };
    expect(searchedCampaigns.count).toBe(1);
    expect(searchedCampaigns.campaigns[0]?.campaignIdentifier).toBe("holiday-2026");

    const promo = await kernel.modules.promotion.create({
      code: "HOLIDAY20",
      valueType: "percentage",
      value: 20,
    });
    const ruleRes = await kernel.app.request(`/admin/promotions/${promo.id}/rules`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        attribute: "product_id",
        operator: "in",
        values: [productId],
      }),
    });
    expect(ruleRes.status).toBe(201);
  });

  it("M4: manages return/refund reasons, converts draft orders into live orders, and applies order edits", async () => {
    const kernel = await createTestZayKernel(
      {},
      { silentNotifications: true, authMiddleware: adminAuth },
    );

    const rrRes = await kernel.app.request("/admin/return-reasons", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ value: "wrong_size", label: "Wrong Size" }),
    });
    expect(rrRes.status).toBe(201);

    const rfrRes = await kernel.app.request("/admin/refund-reasons", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({ label: "Damaged in Transit" }),
    });
    expect(rfrRes.status).toBe(201);

    const region = await kernel.modules.region.create({
      name: "US",
      currencyCode: "usd",
      countries: [{ iso2: "us", name: "United States" }],
    });

    // Create Draft Order -> Convert into real Order
    const draftRes = await kernel.app.request("/admin/draft-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        regionId: region.id,
        email: "vip@zay.test",
        currencyCode: "usd",
        shippingTotal: 500,
        note: "Phone quote",
        items: [{ title: "Custom Studio Apron", unitPrice: 6000, quantity: 2 }],
      }),
    });
    expect(draftRes.status).toBe(201);
    const {
      data: { draft_order },
    } = (await draftRes.json()) as {
      data: { draft_order: { id: string; total: number } };
    };
    expect(draft_order.total).toBe(12500);

    const secondDraftRes = await kernel.app.request("/admin/draft-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        regionId: region.id,
        email: "other@zay.test",
        currencyCode: "usd",
        shippingTotal: 0,
        note: "Online request",
        items: [{ title: "Linen Shirt", unitPrice: 4500, quantity: 1 }],
      }),
    });
    expect(secondDraftRes.status).toBe(201);
    const {
      data: { draft_order: secondDraft },
    } = (await secondDraftRes.json()) as {
      data: { draft_order: { id: string } };
    };

    const sortedDraftsRes = await kernel.app.request(
      "/admin/draft-orders?sort=displayId&direction=desc",
      { headers: { "x-test-role": "super_admin" } },
    );
    expect(sortedDraftsRes.status).toBe(200);
    const { data: sortedDrafts } = (await sortedDraftsRes.json()) as {
      data: { draft_orders: Array<{ id: string }>; count: number };
    };
    expect(sortedDrafts.count).toBe(2);
    expect(sortedDrafts.draft_orders[0]?.id).toBe(secondDraft.id);

    const searchedDraftsRes = await kernel.app.request("/admin/draft-orders?q=vip", {
      headers: { "x-test-role": "super_admin" },
    });
    expect(searchedDraftsRes.status).toBe(200);
    const { data: searchedDrafts } = (await searchedDraftsRes.json()) as {
      data: { draft_orders: Array<{ id: string }>; count: number };
    };
    expect(searchedDrafts.count).toBe(1);
    expect(searchedDrafts.draft_orders[0]?.id).toBe(draft_order.id);

    const convertRes = await kernel.app.request(`/admin/draft-orders/${draft_order.id}/convert`, {
      method: "POST",
      headers: { "x-test-role": "super_admin" },
    });
    expect(convertRes.status).toBe(201);
    const { data: converted } = (await convertRes.json()) as {
      data: {
        draft_order: { status: string; orderId: string };
        order: { id: string; total: number };
      };
    };
    expect(converted.draft_order.status).toBe("completed");
    expect(converted.draft_order.orderId).toBe(converted.order.id);

    // Apply post-checkout Order Edit
    const editRes = await kernel.app.request(`/admin/orders/${converted.order.id}/edits`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
      body: JSON.stringify({
        actions: [{ type: "item_add", title: "Gift Wrap", unitPrice: 500, quantity: 1 }],
      }),
    });
    expect(editRes.status).toBe(201);
    const { data: editBody } = (await editRes.json()) as {
      data: { order_change: { status: string; differenceAmount: number } };
    };
    expect(editBody.order_change.status).toBe("confirmed");
    expect(editBody.order_change.differenceAmount).toBe(500);

    // Incomplete edits are rejected before anything is written
    for (const action of [{ type: "item_add" }, { type: "item_remove" }]) {
      const invalidEditRes = await kernel.app.request(`/admin/orders/${converted.order.id}/edits`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "super_admin" },
        body: JSON.stringify({ actions: [action] }),
      });
      expect(invalidEditRes.status).toBe(400);
    }

    const orderRes = await kernel.app.request(`/admin/orders/${converted.order.id}`, {
      headers: { "x-test-role": "super_admin" },
    });
    const { data: orderBody } = (await orderRes.json()) as {
      data: { order: { total: number; items: unknown[] } };
    };
    expect(orderBody.order.total).toBe(converted.order.total + 500);
    expect(
      orderBody.order.items.filter((i) => (i as { title: string }).title === "Custom Item"),
    ).toEqual([]);
  });
});
