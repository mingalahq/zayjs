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
import { z } from "zod";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type { CreateProductWorkflowResult } from "#workflows/create-products.workflow";
import type { ProductService } from "./service.js";

const setTagsSchema = z.object({
  tagIds: z.array(z.string().min(1)),
});

const linkInventorySchema = z.object({
  inventoryItemId: z.string().min(1),
});

export const MAX_CSV_IMPORT_ROWS = 500;

const importCsvSchema = z.object({
  csv: z
    .string()
    .min(1, "CSV content is required")
    .max(512_000, "CSV payload exceeds maximum allowed size"),
  currencyCode: z.string().length(3).optional().default("usd"),
});

export function escapeCsvCell(val: string | number | null | undefined): string {
  const raw = val === null || val === undefined ? "" : String(val);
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
      throw new ZayHttpError(404, "NOT_FOUND", "Product type not found");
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
      throw new ZayHttpError(404, "NOT_FOUND", "Product tag not found");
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

  // Bulk CSV Import (columns: title,handle,status,variant_title,sku,price)
  router.post("/import/csv", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, importCsvSchema);
    const lines = body.csv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      throw new ZayHttpError(
        400,
        "INVALID_CSV",
        "CSV must contain a header row and at least one product row",
      );
    }

    if (lines.length - 1 > MAX_CSV_IMPORT_ROWS) {
      throw new ZayHttpError(
        400,
        "CSV_TOO_MANY_ROWS",
        `CSV import exceeds maximum of ${MAX_CSV_IMPORT_ROWS} rows`,
      );
    }

    const headers = lines[0]!.split(",").map((h) => h.trim().toLowerCase());
    const idxTitle = headers.indexOf("title");
    const idxHandle = headers.indexOf("handle");
    const idxStatus = headers.indexOf("status");
    const idxVariant = headers.indexOf("variant_title");
    const idxSku = headers.indexOf("sku");
    const idxPrice = headers.indexOf("price");

    if (idxTitle === -1) {
      throw new ZayHttpError(400, "INVALID_CSV", 'CSV header must include "title"');
    }

    const created: string[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i]!.split(",").map((col) => col.trim().replace(/^"|"$/g, ""));
      const title = cols[idxTitle];

      if (!title) {
        continue;
      }

      const handle =
        (idxHandle >= 0 ? cols[idxHandle] : "") ||
        `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${i}`;
      const rawStatus = idxStatus >= 0 ? cols[idxStatus] : "draft";
      const status =
        rawStatus === "published" || rawStatus === "proposed" || rawStatus === "rejected"
          ? rawStatus
          : "draft";
      const variantTitle = (idxVariant >= 0 ? cols[idxVariant] : "") || "Default";
      const sku = idxSku >= 0 && cols[idxSku] ? cols[idxSku] : undefined;
      const amount = idxPrice >= 0 ? Number(cols[idxPrice] ?? "0") : 0;

      try {
        const res = await deps.workflows.execute(deps.createProductsWorkflow, {
          title,
          handle,
          status,
          variants: [
            {
              title: variantTitle,
              sku,
              prices:
                Number.isFinite(amount) && amount > 0
                  ? [{ currencyCode: body.currencyCode.toLowerCase(), amount: Math.round(amount) }]
                  : [],
            },
          ],
        });
        created.push(res.output.product.id);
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
        throw new ZayHttpError(404, "NOT_FOUND", "Image not found");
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
