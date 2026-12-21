import type { ProductCategoryDTO, RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createCategoriesAdminRouter } from "#modules/product/collections-categories-routes";
import type { ProductService } from "#modules/product/product-service";
import type { ZayHonoEnv } from "#rbac/middleware";

describe("admin product category list queries", () => {
  const categories: ProductCategoryDTO[] = [
    {
      id: "cat_1",
      name: "Summer Top",
      handle: "summer-top",
      parentCategoryId: null,
      rank: 0,
      isActive: true,
      isInternal: false,
      metadata: null,
    },
    {
      id: "cat_2",
      name: "Winter Top",
      handle: "winter-top",
      parentCategoryId: null,
      rank: 0,
      isActive: true,
      isInternal: false,
      metadata: null,
    },
    {
      id: "cat_3",
      name: "Sneakers",
      handle: "sneakers",
      parentCategoryId: null,
      rank: 0,
      isActive: true,
      isInternal: false,
      metadata: null,
    },
  ];

  function createApp() {
    const productService = {
      listCategories: vi.fn().mockResolvedValue(categories),
    } as unknown as ProductService;
    const rbac = { hasPermission: () => true } as unknown as RbacServiceLike;
    const app = new Hono<ZayHonoEnv>();

    app.use("*", async (c, next) => {
      c.set("principal", { id: "staff_1", roles: [] });
      await next();
    });
    app.route("/", createCategoriesAdminRouter(productService, rbac));

    return app;
  }

  it("searches and sorts the complete filtered result before paging", async () => {
    const app = createApp();
    const response = await app.request("/?q=top&sort=name&direction=desc&limit=1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        product_categories: [categories[1]],
        count: 2,
        limit: 1,
        offset: 0,
      },
    });
  });

  it("preserves the default order for unsupported sort fields", async () => {
    const app = createApp();
    const response = await app.request("/?sort=id&direction=desc");
    const payload = (await response.json()) as {
      data: { product_categories: ProductCategoryDTO[] };
    };

    expect(payload.data.product_categories.map((category) => category.id)).toEqual([
      "cat_1",
      "cat_2",
      "cat_3",
    ]);
  });
});
