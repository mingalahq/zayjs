import {
  type CatalogTaxonomyRepository,
  type LinkRegistry,
  variantInventoryItemLink,
} from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  addProductImageSchema,
  createProductTagSchema,
  createProductTypeSchema,
  type RbacServiceLike,
  type WorkflowDefinition,
} from "@zay/types";
import { Hono } from "hono";
import { BadRequestError, NotFoundError, parseJsonBody } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type { CreateProductWorkflowResult } from "#workflows/create-products-workflow";
import { importCsvSchema, linkInventorySchema, setTagsSchema } from "./product-schemas.js";
import type { ProductService } from "./product-service.js";

export const MAX_CSV_IMPORT_ROWS = 500;

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;

  if (
    neutralized.includes(",") ||
    neutralized.includes('"') ||
    neutralized.includes("\n") ||
    neutralized.includes("\r")
  ) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }

  return neutralized;
}

export function createProductTypesAdminRouter(
  repo: CatalogTaxonomyRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const product_types = await repo.listTypes();
    return respond.ok(c, { product_types, count: product_types.length });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, createProductTypeSchema);
    const product_type = await repo.createType(body);

    return respond.created(c, { product_type });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const deleted = await repo.deleteType(id);

    if (!deleted) {
      throw new NotFoundError("Product type not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createProductTagsAdminRouter(
  repo: CatalogTaxonomyRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const product_tags = await repo.listTags();
    return respond.ok(c, { product_tags, count: product_tags.length });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, createProductTagSchema);
    const product_tag = await repo.createTag(body);

    return respond.created(c, { product_tag });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const deleted = await repo.deleteTag(id);

    if (!deleted) {
      throw new NotFoundError("Product tag not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createProductExtensionsRouter(deps: {
  catalogTaxonomyRepo: CatalogTaxonomyRepository;
  productService: ProductService;
  linkRegistry: LinkRegistry;
  workflows: WorkflowEngine;
  createProductsWorkflow: WorkflowDefinition<
    Parameters<ProductService["create"]>[0],
    CreateProductWorkflowResult
  >;
  rbac: RbacServiceLike;
}): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  // Bulk CSV Export
  router.get("/export/csv", requirePermission(deps.rbac, "products:read"), async (c) => {
    const products = await deps.productService.list();
    const header = ["id", "title", "handle", "status", "variant_title", "sku"].join(",");
    const rows: string[] = [header];

    for (const p of products) {
      if (p.variants.length === 0) {
        rows.push([p.id, p.title, p.handle, p.status, "", ""].map(escapeCsvCell).join(","));
      } else {
        for (const v of p.variants) {
          rows.push(
            [p.id, p.title, p.handle, p.status, v.title, v.sku ?? ""].map(escapeCsvCell).join(","),
          );
        }
      }
    }

    return c.text(rows.join("\n"), 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="zay-products.csv"',
    });
  });

  interface CsvHeaderIndices {
    title: number;
    handle: number;
    status: number;
    variant: number;
    sku: number;
    price: number;
  }

  const ALLOWED_CSV_STATUSES = new Set(["published", "proposed", "rejected"]);

  function readCsvCell(cols: string[], index: number, fallback = ""): string {
    return index >= 0 ? (cols[index] ?? fallback) : fallback;
  }

  function parseCsvProductRow(
    line: string,
    rowIndex: number,
    indices: CsvHeaderIndices,
    currencyCode: string,
  ) {
    const cols = line.split(",").map((col) => col.trim().replace(/^"|"$/g, ""));
    const title = readCsvCell(cols, indices.title);

    if (!title) {
      return null;
    }

    const handle =
      readCsvCell(cols, indices.handle) ||
      `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${rowIndex}`;
    const rawStatus = readCsvCell(cols, indices.status, "draft");
    const status = (ALLOWED_CSV_STATUSES.has(rawStatus) ? rawStatus : "draft") as
      | "draft"
      | "proposed"
      | "published"
      | "rejected";
    const variantTitle = readCsvCell(cols, indices.variant) || "Default";
    const sku = readCsvCell(cols, indices.sku) || undefined;
    const amount = Number(readCsvCell(cols, indices.price, "0"));
    const prices =
      Number.isFinite(amount) && amount > 0
        ? [{ currencyCode: currencyCode.toLowerCase(), amount: Math.round(amount) }]
        : [];

    return {
      title,
      handle,
      status,
      variants: [{ title: variantTitle, sku, prices }],
    };
  }

  // Bulk CSV Import (columns: title,handle,status,variant_title,sku,price)
  router.post("/import/csv", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, importCsvSchema);
    const lines = body.csv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      throw new BadRequestError("CSV must contain a header row and at least one product row", {
        code: "INVALID_CSV",
      });
    }

    if (lines.length - 1 > MAX_CSV_IMPORT_ROWS) {
      throw new BadRequestError(`CSV import exceeds maximum of ${MAX_CSV_IMPORT_ROWS} rows`, {
        code: "CSV_TOO_MANY_ROWS",
      });
    }

    const headerLine = lines[0] ?? "";
    const headers = headerLine.split(",").map((h) => h.trim().toLowerCase());
    const indices: CsvHeaderIndices = {
      title: headers.indexOf("title"),
      handle: headers.indexOf("handle"),
      status: headers.indexOf("status"),
      variant: headers.indexOf("variant_title"),
      sku: headers.indexOf("sku"),
      price: headers.indexOf("price"),
    };

    if (indices.title === -1) {
      throw new BadRequestError('CSV header must include "title"', { code: "INVALID_CSV" });
    }

    const created: string[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 1; i < lines.length; i++) {
      const payload = parseCsvProductRow(lines[i]!, i, indices, body.currencyCode);

      if (!payload) {
        continue;
      }

      try {
        const result = await deps.workflows.execute(deps.createProductsWorkflow, payload);
        created.push(result.output.product.id);
      } catch (err) {
        errors.push({
          row: i + 1,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return respond.created(c, {
      importedCount: created.length,
      productIds: created,
      errors,
    });
  });

  // Multi-image gallery
  router.get("/:id/images", requirePermission(deps.rbac, "products:read"), async (c) => {
    const images = await deps.catalogTaxonomyRepo.listImages(c.req.param("id"));
    return respond.ok(c, { images, count: images.length });
  });

  router.post("/:id/images", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, addProductImageSchema);
    const image = await deps.catalogTaxonomyRepo.addImage(c.req.param("id"), body);

    return respond.created(c, { image });
  });

  router.delete(
    "/:id/images/:imageId",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const imageId = c.req.param("imageId");
      const deleted = await deps.catalogTaxonomyRepo.deleteImage(imageId);

      if (!deleted) {
        throw new NotFoundError("Image not found");
      }

      return respond.ok(c, { id: imageId, deleted: true });
    },
  );

  // Product tags assignment
  router.get("/:id/tags", requirePermission(deps.rbac, "products:read"), async (c) => {
    const tags = await deps.catalogTaxonomyRepo.listProductTags(c.req.param("id"));
    return respond.ok(c, { tags, count: tags.length });
  });

  router.put("/:id/tags", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, setTagsSchema);
    const tags = await deps.catalogTaxonomyRepo.setProductTags(c.req.param("id"), body.tagIds);

    return respond.ok(c, { tags });
  });

  // Variant <-> Inventory Item linking
  router.get(
    "/:id/variants/:variantId/inventory-items",
    requirePermission(deps.rbac, "products:read"),
    async (c) => {
      const variantId = c.req.param("variantId");
      const { map } = await deps.linkRegistry.findLinkedIds("product_variant", "inventory_item", [
        variantId,
      ]);

      return respond.ok(c, { inventoryItemIds: map.get(variantId) ?? [] });
    },
  );

  router.post(
    "/:id/variants/:variantId/inventory-items",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const variantId = c.req.param("variantId");
      const body = await parseJsonBody(c, linkInventorySchema);
      await deps.linkRegistry.createLink(variantInventoryItemLink, variantId, body.inventoryItemId);

      return respond.created(c, {
        variantId,
        inventoryItemId: body.inventoryItemId,
        linked: true,
      });
    },
  );

  return router;
}
