import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { applyPagination, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { ProductService } from "./product-service.js";

export function createCollectionsAdminRouter(
  productService: ProductService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const pagination = parsePagination(c);
    const items = await productService.listCollections();
    const page = applyPagination(items, pagination, (col) => `${col.title} ${col.handle}`, {
      title: (col) => col.title,
      handle: (col) => col.handle,
    });

    return respond.ok(c, {
      collections: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody<Parameters<ProductService["createCollection"]>[0]>(c);
    const collection = await productService.createCollection(body);

    return respond.created(c, { collection });
  });

  router.patch("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody<Parameters<ProductService["updateCollection"]>[1]>(c);
    const collection = await productService.updateCollection(c.req.param("id"), body);

    if (!collection) {
      throw new ZayHttpError(404, "NOT_FOUND", "Collection not found");
    }

    return respond.ok(c, { collection });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const deleted = await productService.deleteCollection(c.req.param("id"));

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Collection not found");
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}

export function createCategoriesAdminRouter(
  productService: ProductService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const pagination = parsePagination(c);
    const items = await productService.listCategories();
    const page = applyPagination(items, pagination, (cat) => `${cat.name} ${cat.handle}`, {
      name: (cat) => cat.name,
      handle: (cat) => cat.handle,
    });

    return respond.ok(c, {
      product_categories: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody<Parameters<ProductService["createCategory"]>[0]>(c);
    const product_category = await productService.createCategory(body);

    return respond.created(c, { product_category });
  });

  router.patch("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody<Parameters<ProductService["updateCategory"]>[1]>(c);
    const product_category = await productService.updateCategory(c.req.param("id"), body);

    if (!product_category) {
      throw new ZayHttpError(404, "NOT_FOUND", "Category not found");
    }

    return respond.ok(c, { product_category });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const deleted = await productService.deleteCategory(c.req.param("id"));

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Category not found");
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}

export function createCollectionsStoreRouter(productService: ProductService): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const pagination = parsePagination(c);
    const items = await productService.listCollections();
    const page = applyPagination(items, pagination, (col) => `${col.title} ${col.handle}`);

    return respond.ok(c, {
      collections: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.get("/:id", async (c) => {
    const idOrHandle = c.req.param("id");
    const items = await productService.listCollections();
    const collection = items.find((col) => col.id === idOrHandle || col.handle === idOrHandle);

    if (!collection) {
      throw new ZayHttpError(404, "NOT_FOUND", "Collection not found");
    }

    return respond.ok(c, { collection });
  });

  return router;
}

export function createCategoriesStoreRouter(productService: ProductService): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const pagination = parsePagination(c);
    const items = (await productService.listCategories()).filter(
      (cat) => cat.isActive && !cat.isInternal,
    );
    const page = applyPagination(items, pagination, (cat) => `${cat.name} ${cat.handle}`);

    return respond.ok(c, {
      product_categories: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  router.get("/:id", async (c) => {
    const idOrHandle = c.req.param("id");
    const items = await productService.listCategories();
    const category = items.find(
      (cat) =>
        (cat.id === idOrHandle || cat.handle === idOrHandle) && cat.isActive && !cat.isInternal,
    );

    if (!category) {
      throw new ZayHttpError(404, "NOT_FOUND", "Category not found");
    }

    return respond.ok(c, { product_category: category });
  });

  return router;
}
