import {
  type LinkRegistry,
  productSalesChannelLink,
  variantInventoryItemLink,
  variantPriceSetLink,
} from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  type ProductDTO,
  type ProductStatus,
  type ProviderRegistryLike,
  priceInputSchema,
  type RbacServiceLike,
  replaceVariantPricesSchema,
  type WorkflowDefinition,
} from "@zay/types";
import { Hono } from "hono";
import { z } from "zod";
import { projectFields } from "#http/cache";
import { applyPagination, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type { CreateProductWorkflowResult } from "#workflows/create-products.workflow";
import type { InventoryService } from "../inventory/service.js";
import type { PricingService } from "../pricing/service.js";
import type { RegionService } from "../region/service.js";
import type { SalesChannelService } from "../sales-channel/service.js";
import type { ProductService } from "./service.js";

export interface ProductRouteDeps {
  productService: ProductService;
  pricingService: PricingService;
  inventoryService?: InventoryService;
  regionService: RegionService;
  salesChannelService: SalesChannelService;
  linkRegistry: LinkRegistry;
  workflows: WorkflowEngine;
  createProductsWorkflow: WorkflowDefinition<
    Parameters<ProductService["create"]>[0],
    CreateProductWorkflowResult
  >;
  rbac: RbacServiceLike;
}

const syncSalesChannelsSchema = z.object({
  add: z.array(z.string().min(1)).optional().default([]),
  remove: z.array(z.string().min(1)).optional().default([]),
});

const createProductBodySchema = z
  .object({
    autoCreateInventory: z.boolean().optional(),
  })
  .passthrough();

const createVariantBodySchema = z
  .object({
    prices: z.array(priceInputSchema).optional(),
    autoCreateInventory: z.boolean().optional(),
  })
  .passthrough();

async function hydrateProducts(
  products: ProductDTO[],
  deps: Pick<ProductRouteDeps, "linkRegistry" | "pricingService" | "salesChannelService">,
  priceOptions?: { currencyCode?: string; quantity?: number; includePriceSets?: boolean },
): Promise<ProductDTO[]> {
  if (products.length === 0) {
    return [];
  }

  const productIds = products.map((p) => p.id);
  const variantIds = products.flatMap((p) => p.variants.map((v) => v.id));

  const [{ map: productChannelMap }, { map: variantPriceSetMap }] = await Promise.all([
    deps.linkRegistry.findLinkedIds("product", "sales_channel", productIds),
    deps.linkRegistry.findLinkedIds("product_variant", "price_set", variantIds),
  ]);

  const allChannelIds = Array.from(new Set(Array.from(productChannelMap.values()).flat()));
  const channels =
    allChannelIds.length > 0 ? await deps.salesChannelService.findByIds(allChannelIds) : [];
  const channelById = new Map(channels.map((c) => [c.id, c]));

  const allPriceSetIds = Array.from(new Set(Array.from(variantPriceSetMap.values()).flat()));

  let calculatedByPriceSet = new Map<
    string,
    Awaited<ReturnType<PricingService["calculatePrices"]>> extends Map<string, infer V> ? V : never
  >();

  if (priceOptions?.currencyCode) {
    calculatedByPriceSet = await deps.pricingService.calculatePrices(allPriceSetIds, {
      currencyCode: priceOptions.currencyCode,
      quantity: priceOptions.quantity ?? 1,
    });
  }

  const priceSetsById = new Map<
    string,
    Awaited<ReturnType<PricingService["findPriceSetsByIds"]>>[number]
  >();

  if (priceOptions?.includePriceSets && allPriceSetIds.length > 0) {
    const sets = await deps.pricingService.findPriceSetsByIds(allPriceSetIds);

    for (const s of sets) {
      priceSetsById.set(s.id, s);
    }
  }

  return products.map((product) => {
    const linkedChannelIds = productChannelMap.get(product.id) ?? [];
    const salesChannels = linkedChannelIds
      .map((id) => channelById.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const variants = product.variants.map((variant) => {
      const priceSetId = variantPriceSetMap.get(variant.id)?.[0];
      const calculatedPrice = priceSetId ? (calculatedByPriceSet.get(priceSetId) ?? null) : null;
      const priceSet = priceSetId ? priceSetsById.get(priceSetId) : undefined;

      return {
        ...variant,
        ...(priceOptions?.currencyCode ? { calculatedPrice } : {}),
        ...(priceOptions?.includePriceSets
          ? {
              metadata: {
                ...(variant.metadata ?? {}),
                priceSetId: priceSetId ?? null,
                prices: priceSet?.prices ?? [],
              },
            }
          : {}),
      };
    });

    return {
      ...product,
      salesChannels,
      variants,
    };
  });
}

export function createProductAdminRouter(deps: ProductRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(deps.rbac, "products:read"), async (c) => {
    const currencyCode = c.req.query("currency_code") ?? "usd";
    const salesChannelId = c.req.query("sales_channel_id")?.trim() || undefined;
    const pagination = parsePagination(c);
    let productIdsFilter: string[] | undefined;

    if (salesChannelId) {
      const { map } = await deps.linkRegistry.findLinkedIds("sales_channel", "product", [
        salesChannelId,
      ]);
      productIdsFilter = Array.from(new Set(map.get(salesChannelId) ?? []));

      if (productIdsFilter.length === 0) {
        return respond.ok(c, {
          products: [],
          count: 0,
          limit: pagination.limit,
          offset: pagination.offset,
        });
      }
    }

    const page = await deps.productService.listPaginated({
      status: pagination.status as ProductStatus | undefined,
      ids: productIdsFilter,
      q: pagination.q,
      limit: pagination.limit,
      offset: pagination.offset,
    });
    const hydrated = await hydrateProducts(page.items, deps, { currencyCode });
    const fields = c.req.query("fields");

    return respond.ok(c, {
      products: fields ? projectFields(hydrated, fields) : hydrated,
      count: page.count,
      limit: pagination.limit,
      offset: pagination.offset,
    });
  });

  router.get("/:id", requirePermission(deps.rbac, "products:read"), async (c) => {
    const currencyCode = c.req.query("currency_code") ?? "usd";
    const product = await deps.productService.retrieve(c.req.param("id"));

    if (!product) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode,
      includePriceSets: true,
    });

    return respond.ok(c, { product: hydrated });
  });

  router.post("/", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, createProductBodySchema);
    const shouldAutoCreateInventory = body.autoCreateInventory === true;
    const result = await deps.workflows.execute(
      deps.createProductsWorkflow,
      body as unknown as Parameters<ProductService["create"]>[0],
    );

    if (shouldAutoCreateInventory && deps.inventoryService) {
      for (const variant of result.output.product.variants) {
        if (variant.manageInventory === false) {
          continue;
        }

        const invItem = await deps.inventoryService.createItem({
          sku: variant.sku ?? null,
          title: `${result.output.product.title} (${variant.title})`,
          requiresShipping: true,
        });
        await deps.linkRegistry.createLink(variantInventoryItemLink, variant.id, invItem.id);
      }
    }

    const [hydrated] = await hydrateProducts([result.output.product], deps, {
      currencyCode: "usd",
      includePriceSets: true,
    });

    return respond.created(c, {
      product: hydrated,
      price_sets: result.output.priceSets,
      workflow_run_id: result.runId,
    });
  });

  router.patch("/:id", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody<Parameters<ProductService["update"]>[1]>(c);
    const product = await deps.productService.update(c.req.param("id"), body);

    if (!product) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode: "usd",
      includePriceSets: true,
    });

    return respond.ok(c, { product: hydrated });
  });

  router.post("/:id/sales-channels", requirePermission(deps.rbac, "products:write"), async (c) => {
    const productId = c.req.param("id");
    const product = await deps.productService.retrieve(productId);

    if (!product) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    const body = await parseJsonBody(c, syncSalesChannelsSchema);

    for (const scId of body.add) {
      await deps.linkRegistry.createLink(productSalesChannelLink, productId, scId);
    }

    for (const scId of body.remove) {
      await deps.linkRegistry.dismissLink(productSalesChannelLink, productId, scId);
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode: "usd",
      includePriceSets: true,
    });

    return respond.ok(c, { product: hydrated });
  });

  // Variant CRUD & Price Set updates
  router.post("/:id/variants", requirePermission(deps.rbac, "products:write"), async (c) => {
    const productId = c.req.param("id");
    const body = await parseJsonBody(c, createVariantBodySchema);
    const variant = await deps.productService.addVariant(
      productId,
      body as unknown as Parameters<ProductService["addVariant"]>[1],
    );
    const initialPrices = body.prices ?? [];
    const priceSet = await deps.pricingService.createPriceSet(initialPrices);
    await deps.linkRegistry.createLink(variantPriceSetLink, variant.id, priceSet.id);

    if (
      body.autoCreateInventory === true &&
      deps.inventoryService &&
      variant.manageInventory !== false
    ) {
      const product = await deps.productService.retrieve(productId);
      const invItem = await deps.inventoryService.createItem({
        sku: variant.sku ?? null,
        title: product ? `${product.title} (${variant.title})` : variant.title,
        requiresShipping: true,
      });
      await deps.linkRegistry.createLink(variantInventoryItemLink, variant.id, invItem.id);
    }

    return respond.created(c, { variant, price_set: priceSet });
  });

  router.patch(
    "/:id/variants/:variantId",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const body = await parseJsonBody<Parameters<ProductService["updateVariant"]>[2]>(c);
      const variant = await deps.productService.updateVariant(
        c.req.param("id"),
        c.req.param("variantId"),
        body,
      );

      if (!variant) {
        throw new ZayHttpError(404, "NOT_FOUND", "Variant not found");
      }

      return respond.ok(c, { variant });
    },
  );

  router.put(
    "/:id/variants/:variantId/prices",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const variantId = c.req.param("variantId");
      const { prices } = await parseJsonBody(c, replaceVariantPricesSchema);
      const { map } = await deps.linkRegistry.findLinkedIds("product_variant", "price_set", [
        variantId,
      ]);
      const priceSetId = map.get(variantId)?.[0];

      if (!priceSetId) {
        const created = await deps.pricingService.createPriceSet(prices);
        await deps.linkRegistry.createLink(variantPriceSetLink, variantId, created.id);

        return respond.ok(c, { price_set: created });
      }

      const updated = await deps.pricingService.replacePriceSetPrices(priceSetId, prices);

      return respond.ok(c, { price_set: updated });
    },
  );

  router.delete(
    "/:id/variants/:variantId",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const deleted = await deps.productService.deleteVariant(
        c.req.param("id"),
        c.req.param("variantId"),
      );

      if (!deleted) {
        throw new ZayHttpError(404, "NOT_FOUND", "Variant not found");
      }

      return respond.ok(c, { id: c.req.param("variantId"), deleted: true });
    },
  );

  router.delete("/:id", requirePermission(deps.rbac, "products:write"), async (c) => {
    const deleted = await deps.productService.delete(c.req.param("id"));

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}

export function createCollectionsAdminRouter(
  productService: ProductService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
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
    const page = applyPagination(items, pagination, (cat) => `${cat.name} ${cat.handle}`);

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

export function createProductStoreRouter(deps: ProductRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  async function resolveCurrencyCode(
    regionId?: string,
    currencyCodeParam?: string,
  ): Promise<string | undefined> {
    if (currencyCodeParam) {
      return currencyCodeParam.toLowerCase();
    }

    if (regionId) {
      const region = await deps.regionService.retrieve(regionId);

      if (region) {
        return region.currencyCode.toLowerCase();
      }
    }

    return undefined;
  }

  router.get("/", async (c) => {
    const salesChannelId = c.req.query("sales_channel_id");
    const regionId = c.req.query("region_id");
    const quantity = Number(c.req.query("quantity") ?? "1") || 1;
    const pagination = parsePagination(c);
    const currencyCode = await resolveCurrencyCode(regionId, c.req.query("currency_code"));

    let productIdsFilter: string[] | undefined;
    const scopedChannels = c.get("scopedSalesChannelIds");
    let effectiveChannelIds: string[] | null = null;

    if (salesChannelId) {
      effectiveChannelIds = [salesChannelId];
    } else if (scopedChannels && scopedChannels.length > 0) {
      effectiveChannelIds = scopedChannels;
    }

    if (effectiveChannelIds) {
      const { map } = await deps.linkRegistry.findLinkedIds(
        "sales_channel",
        "product",
        effectiveChannelIds,
      );
      productIdsFilter = Array.from(
        new Set(effectiveChannelIds.flatMap((cid) => map.get(cid) ?? [])),
      );

      if (productIdsFilter.length === 0) {
        return respond.ok(c, {
          products: [],
          count: 0,
          limit: pagination.limit,
          offset: pagination.offset,
        });
      }
    }

    const page = await deps.productService.listPaginated({
      status: "published",
      ids: productIdsFilter,
      q: pagination.q,
      limit: pagination.limit,
      offset: pagination.offset,
    });
    const hydrated = await hydrateProducts(page.items, deps, {
      currencyCode,
      quantity,
    });

    const fields = c.req.query("fields");

    return respond.ok(c, {
      products: fields ? projectFields(hydrated, fields) : hydrated,
      count: page.count,
      limit: pagination.limit,
      offset: pagination.offset,
    });
  });

  router.get("/:id", async (c) => {
    const regionId = c.req.query("region_id");
    const quantity = Number(c.req.query("quantity") ?? "1") || 1;
    const currencyCode = await resolveCurrencyCode(regionId, c.req.query("currency_code"));

    const product = await deps.productService.retrieve(c.req.param("id"));

    if (product?.status !== "published") {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode,
      quantity,
    });

    return respond.ok(c, { product: hydrated });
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

export function createSearchStoreRouter(providers: ProviderRegistryLike): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const q = c.req.query("q")?.trim() ?? "";
    const categoryId = c.req.query("category_id")?.trim() || undefined;
    const collectionId = c.req.query("collection_id")?.trim() || undefined;
    const rawLimit = Number(c.req.query("limit") ?? "20");
    const rawOffset = Number(c.req.query("offset") ?? "0");
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 20;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

    const searchProvider = providers.get("search");
    const filters: Record<string, unknown> = {};

    if (collectionId) {
      filters.collectionId = collectionId;
    }

    if (categoryId) {
      filters.categoryIds = categoryId;
    }

    const result = await searchProvider.search("products", {
      q,
      filters,
      limit,
      offset,
    });

    return respond.ok(c, {
      provider: searchProvider.id,
      ...result,
    });
  });

  return router;
}
