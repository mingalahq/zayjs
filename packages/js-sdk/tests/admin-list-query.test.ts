import { describe, expect, it } from "vitest";
import { createZaySDK } from "../src/index.js";

describe("Admin list query parameters", () => {
  it("sends typed search and sorting parameters to platform and settings list endpoints", async () => {
    const urls: URL[] = [];
    const sdk = createZaySDK({
      baseUrl: "https://api.example.com",
      fetch: async (input) => {
        urls.push(new URL(String(input)));
        return new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    await sdk.admin.users.list({ q: "alex", sort: "email", direction: "desc" });
    await sdk.admin.regions.list({ q: "asia", sort: "name", direction: "asc" });
    await sdk.admin.inventory.listLocations({ q: "warehouse", sort: "name", direction: "desc" });
    await sdk.admin.outbox.list({
      limit: 20,
      offset: 40,
      q: "order.placed",
      sort: "createdAt",
      direction: "desc",
    });
    await sdk.admin.workflows.listExecutions({
      limit: 20,
      offset: 20,
      q: "complete-cart",
      sort: "workflowName",
      direction: "asc",
    });

    expect(
      urls.map((url) => ({
        path: url.pathname,
        q: url.searchParams.get("q"),
        sort: url.searchParams.get("sort"),
        direction: url.searchParams.get("direction"),
      })),
    ).toEqual([
      { path: "/admin/users", q: "alex", sort: "email", direction: "desc" },
      { path: "/admin/regions", q: "asia", sort: "name", direction: "asc" },
      { path: "/admin/stock-locations", q: "warehouse", sort: "name", direction: "desc" },
      { path: "/admin/outbox", q: "order.placed", sort: "createdAt", direction: "desc" },
      {
        path: "/admin/workflows/executions",
        q: "complete-cart",
        sort: "workflowName",
        direction: "asc",
      },
    ]);

    expect(urls[3]?.searchParams.get("offset")).toBe("40");
    expect(urls[4]?.searchParams.get("limit")).toBe("20");
  });
});
