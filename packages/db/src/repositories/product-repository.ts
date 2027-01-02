import type {
  CreateProductCategoryInput,
  CreateProductCollectionInput,
  CreateProductInput,
  ProductCategoryDTO,
  ProductCollectionDTO,
  ProductDTO,
  ProductOptionDTO,
  ProductStatus,
  ProductVariantDTO,
  RemoteQueryFindAllOptions,
  UpdateProductCategoryInput,
  UpdateProductCollectionInput,
  UpdateProductInput,
  UpdateProductVariantInput,
} from "@zay/types";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  type SQL,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { escapeLikePattern } from "../query-utils.js";
import {
  productCategories,
  productCategoryProducts,
  productCollections,
  productOptions,
  products,
  productVariants,
} from "../schemas/product.js";

export interface ProductListFilters {
  status?: ProductStatus;
  ids?: string[];
  handle?: string;
  collectionId?: string;
  createdAfter?: Date;
  createdBefore?: Date;
  updatedAfter?: Date;
  updatedBefore?: Date;
  sort?: string;
  direction?: "asc" | "desc";
}

export interface AddVariantRecordInput {
  title: string;
  sku?: string | null;
  barcode?: string | null;
  options?: Record<string, string>;
  manageInventory?: boolean;
  allowBackorder?: boolean;
  variantRank?: number;
  metadata?: Record<string, unknown>;
}

/**
 * Product catalog persistence contract.
 * - `findById` / `update*` return `null` when the target record does not exist.
 * - `hardDelete`, `softDelete`, and `delete*` return `true` when a record was removed, or `false` if not found.
 */
export interface ProductRepository {
  list(filters?: ProductListFilters, options?: RemoteQueryFindAllOptions): Promise<ProductDTO[]>;
  listPaginated(
    filters: ProductListFilters & { ids?: string[]; q?: string; limit: number; offset: number },
  ): Promise<{ items: ProductDTO[]; count: number }>;
  findById(id: string): Promise<ProductDTO | null>;
  findByIds(ids: string[]): Promise<ProductDTO[]>;
  findVariantsByIds(variantIds: string[]): Promise<ProductVariantDTO[]>;
  findCategoryIdsByProductIds?(productIds: string[]): Promise<Map<string, string[]>>;
  create(input: CreateProductInput & { handle: string }): Promise<ProductDTO>;
  update(id: string, input: UpdateProductInput): Promise<ProductDTO | null>;
  hardDelete(id: string): Promise<boolean>;
  softDelete(id: string): Promise<boolean>;
  hasHandle(
    kind: "product" | "collection" | "category",
    handle: string,
    excludeId?: string,
  ): Promise<boolean>;
  // Variant CRUD
  addVariant(productId: string, input: AddVariantRecordInput): Promise<ProductVariantDTO>;
  updateVariant(
    productId: string,
    variantId: string,
    input: UpdateProductVariantInput,
  ): Promise<ProductVariantDTO | null>;
  deleteVariant(productId: string, variantId: string): Promise<boolean>;
  // Collections CRUD
  listCollections(): Promise<ProductCollectionDTO[]>;
  createCollection(
    input: CreateProductCollectionInput & { handle: string },
  ): Promise<ProductCollectionDTO>;
  updateCollection(
    id: string,
    input: UpdateProductCollectionInput,
  ): Promise<ProductCollectionDTO | null>;
  deleteCollection(id: string): Promise<boolean>;
  // Categories CRUD
  listCategories(): Promise<ProductCategoryDTO[]>;
  createCategory(
    input: CreateProductCategoryInput & { handle: string },
  ): Promise<ProductCategoryDTO>;
  updateCategory(id: string, input: UpdateProductCategoryInput): Promise<ProductCategoryDTO | null>;
  deleteCategory(id: string): Promise<boolean>;
}

export class PostgresProductRepository implements ProductRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async hasHandle(
    kind: "product" | "collection" | "category",
    handle: string,
    excludeId?: string,
  ): Promise<boolean> {
    const tableByKind = {
      product: products,
      collection: productCollections,
      category: productCategories,
    } as const;
    const tbl = tableByKind[kind];
    const condition = excludeId
      ? and(eq(tbl.handle, handle), ne(tbl.id, excludeId))
      : eq(tbl.handle, handle);
    const rows = await this.db.select({ id: tbl.id }).from(tbl).where(condition).limit(1);

    return rows.length > 0;
  }

  private toVariantDTO(v: typeof productVariants.$inferSelect): ProductVariantDTO {
    return {
      id: v.id,
      productId: v.productId,
      title: v.title,
      sku: v.sku ?? null,
      barcode: v.barcode ?? null,
      options: v.options,
      manageInventory: v.manageInventory,
      allowBackorder: v.allowBackorder,
      variantRank: v.variantRank,
      metadata: v.metadata ?? null,
    };
  }

  private async hydrateProducts(rows: Array<typeof products.$inferSelect>): Promise<ProductDTO[]> {
    if (rows.length === 0) {
      return [];
    }

    const productIds = rows.map((p) => p.id);

    const [optRows, varRows, categoryRows] = await Promise.all([
      this.db.select().from(productOptions).where(inArray(productOptions.productId, productIds)),
      this.db
        .select()
        .from(productVariants)
        .where(
          and(inArray(productVariants.productId, productIds), isNull(productVariants.deletedAt)),
        )
        .orderBy(asc(productVariants.variantRank)),
      this.db
        .select()
        .from(productCategoryProducts)
        .where(inArray(productCategoryProducts.productId, productIds)),
    ]);

    const optionsByProduct = new Map<string, ProductOptionDTO[]>();

    for (const o of optRows) {
      const list = optionsByProduct.get(o.productId) ?? [];
      list.push({ id: o.id, productId: o.productId, title: o.title, values: o.values });
      optionsByProduct.set(o.productId, list);
    }

    const variantsByProduct = new Map<string, ProductVariantDTO[]>();

    for (const v of varRows) {
      const list = variantsByProduct.get(v.productId) ?? [];
      list.push(this.toVariantDTO(v));
      variantsByProduct.set(v.productId, list);
    }

    const categoryIdsByProduct = new Map<string, string[]>();

    for (const row of categoryRows) {
      const list = categoryIdsByProduct.get(row.productId) ?? [];
      list.push(row.productCategoryId);
      categoryIdsByProduct.set(row.productId, list);
    }

    return rows.map((p) => ({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle ?? null,
      handle: p.handle,
      description: p.description ?? null,
      status: p.status as ProductStatus,
      thumbnail: p.thumbnail ?? null,
      collectionId: p.collectionId ?? null,
      categoryIds: categoryIdsByProduct.get(p.id) ?? [],
      options: optionsByProduct.get(p.id) ?? [],
      variants: variantsByProduct.get(p.id) ?? [],
      metadata: p.metadata ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));
  }

  async list(
    filters?: ProductListFilters,
    options: RemoteQueryFindAllOptions = {},
  ): Promise<ProductDTO[]> {
    const conditions = [isNull(products.deletedAt)];

    if (filters?.status) {
      conditions.push(eq(products.status, filters.status));
    }

    if (filters?.handle) {
      conditions.push(eq(products.handle, filters.handle));
    }

    if (filters?.collectionId) {
      conditions.push(eq(products.collectionId, filters.collectionId));
    }

    if (filters?.ids) {
      if (filters.ids.length === 0) {
        return [];
      }

      conditions.push(inArray(products.id, filters.ids));
    }

    const query = this.db
      .select()
      .from(products)
      .where(and(...conditions))
      .$dynamic();
    const rows = await (options.limit === undefined ? query : query.limit(options.limit));

    return this.hydrateProducts(rows);
  }

  async listPaginated(
    filters: ProductListFilters & { ids?: string[]; q?: string; limit: number; offset: number },
  ): Promise<{ items: ProductDTO[]; count: number }> {
    const conditions: SQL[] = [isNull(products.deletedAt)];

    if (filters.status) {
      conditions.push(eq(products.status, filters.status));
    }

    if (filters.handle) {
      conditions.push(eq(products.handle, filters.handle));
    }

    if (filters.collectionId) {
      conditions.push(eq(products.collectionId, filters.collectionId));
    }

    if (filters.createdAfter) {
      conditions.push(gte(products.createdAt, filters.createdAfter));
    }

    if (filters.createdBefore) {
      conditions.push(lte(products.createdAt, filters.createdBefore));
    }

    if (filters.updatedAfter) {
      conditions.push(gte(products.updatedAt, filters.updatedAfter));
    }

    if (filters.updatedBefore) {
      conditions.push(lte(products.updatedAt, filters.updatedBefore));
    }

    if (filters.ids) {
      if (filters.ids.length === 0) {
        return { items: [], count: 0 };
      }

      conditions.push(inArray(products.id, filters.ids));
    }

    const trimmedQuery = filters.q?.trim();

    if (trimmedQuery) {
      const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
      const searchCond = or(ilike(products.title, pattern), ilike(products.handle, pattern));

      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = and(...conditions);

    const [totalRows, pageRows] = await Promise.all([
      this.db.select({ value: count() }).from(products).where(whereClause),
      this.db
        .select()
        .from(products)
        .where(whereClause)
        .orderBy(
          ...(() => {
            const direction = filters.direction === "asc" ? asc : desc;
            if (filters.sort === "title") {
              return [direction(products.title), asc(products.id)];
            }
            if (filters.sort === "handle") {
              return [direction(products.handle), asc(products.id)];
            }
            if (filters.sort === "status") {
              return [direction(products.status), asc(products.id)];
            }
            if (filters.sort === "updatedAt") {
              return [direction(products.updatedAt), asc(products.id)];
            }
            return [desc(products.createdAt), asc(products.id)];
          })(),
        )
        .limit(filters.limit)
        .offset(filters.offset),
    ]);

    return {
      items: await this.hydrateProducts(pageRows),
      count: Number(totalRows[0]?.value ?? 0),
    };
  }

  async findById(id: string): Promise<ProductDTO | null> {
    const rows = await this.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrateProducts(rows);

    return hydrated[0] ?? null;
  }

  async findByIds(ids: string[]): Promise<ProductDTO[]> {
    return this.list({ ids });
  }

  async findVariantsByIds(variantIds: string[]): Promise<ProductVariantDTO[]> {
    if (variantIds.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(productVariants)
      .where(and(inArray(productVariants.id, variantIds), isNull(productVariants.deletedAt)));

    return rows.map((v) => this.toVariantDTO(v));
  }

  async create(input: CreateProductInput & { handle: string }): Promise<ProductDTO> {
    const productId = generateEntityId("prod");
    const inserted = await withPersistenceErrors(() =>
      this.db.transaction(async (tx) => {
        const [productRow] = await tx
          .insert(products)
          .values({
            id: productId,
            title: input.title,
            subtitle: input.subtitle ?? null,
            handle: input.handle,
            description: input.description ?? null,
            status: input.status ?? "draft",
            thumbnail: input.thumbnail ?? null,
            collectionId: input.collectionId ?? null,
            metadata: input.metadata ?? null,
          })
          .returning();

        const optionInputs = input.options ?? [];

        if (optionInputs.length > 0) {
          await tx.insert(productOptions).values(
            optionInputs.map((option) => ({
              id: generateEntityId("opt"),
              productId,
              title: option.title,
              values: option.values ?? [],
            })),
          );
        }

        const variantInputs =
          input.variants && input.variants.length > 0
            ? input.variants
            : [{ title: "Default Variant" }];

        await tx.insert(productVariants).values(
          variantInputs.map((variantInput, index) => ({
            id: generateEntityId("var"),
            productId,
            title: variantInput.title,
            sku: variantInput.sku ?? null,
            barcode: variantInput.barcode ?? null,
            options: variantInput.options ?? {},
            manageInventory: variantInput.manageInventory ?? true,
            allowBackorder: variantInput.allowBackorder ?? false,
            variantRank: variantInput.variantRank ?? index,
            metadata: variantInput.metadata ?? null,
          })),
        );

        const uniqueCategoryIds = Array.from(new Set(input.categoryIds ?? []));
        if (uniqueCategoryIds.length > 0) {
          await tx
            .insert(productCategoryProducts)
            .values(
              uniqueCategoryIds.map((productCategoryId) => ({
                productId,
                productCategoryId,
              })),
            )
            .onConflictDoNothing();
        }

        return productRow;
      }),
    );

    const hydrated = await this.hydrateProducts(inserted ? [inserted] : []);
    const createdProduct = hydrated[0];

    if (!createdProduct) {
      throw new Error("Failed to hydrate created product.");
    }

    return createdProduct;
  }

  async update(id: string, input: UpdateProductInput): Promise<ProductDTO | null> {
    const values: Partial<typeof products.$inferInsert> = { updatedAt: new Date() };

    if (input.title !== undefined) {
      values.title = input.title;
    }

    if (input.subtitle !== undefined) {
      values.subtitle = input.subtitle;
    }

    if (input.handle !== undefined) {
      values.handle = input.handle;
    }

    if (input.description !== undefined) {
      values.description = input.description;
    }

    if (input.status !== undefined) {
      values.status = input.status;
    }

    if (input.thumbnail !== undefined) {
      values.thumbnail = input.thumbnail;
    }

    if (input.collectionId !== undefined) {
      values.collectionId = input.collectionId;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await withPersistenceErrors(() =>
      this.db.transaction(async (tx) => {
        const updatedRows = await tx
          .update(products)
          .set(values)
          .where(and(eq(products.id, id), isNull(products.deletedAt)))
          .returning();

        if (updatedRows.length > 0 && input.categoryIds !== undefined) {
          await tx.delete(productCategoryProducts).where(eq(productCategoryProducts.productId, id));

          const uniqueCategoryIds = Array.from(new Set(input.categoryIds));
          if (uniqueCategoryIds.length > 0) {
            await tx
              .insert(productCategoryProducts)
              .values(
                uniqueCategoryIds.map((productCategoryId) => ({
                  productId: id,
                  productCategoryId,
                })),
              )
              .onConflictDoNothing();
          }
        }

        return updatedRows;
      }),
    );
    const hydrated = await this.hydrateProducts(rows);

    return hydrated[0] ?? null;
  }

  async hardDelete(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(products)
      .where(eq(products.id, id))
      .returning({ id: products.id });

    return rows.length > 0;
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await this.db
      .update(products)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .returning({ id: products.id });

    return rows.length > 0;
  }

  async addVariant(productId: string, input: AddVariantRecordInput): Promise<ProductVariantDTO> {
    const [row] = await this.db
      .insert(productVariants)
      .values({
        id: generateEntityId("var"),
        productId,
        title: input.title,
        sku: input.sku ?? null,
        barcode: input.barcode ?? null,
        options: input.options ?? {},
        manageInventory: input.manageInventory ?? true,
        allowBackorder: input.allowBackorder ?? false,
        variantRank: input.variantRank ?? 0,
        metadata: input.metadata ?? null,
      })
      .returning();

    return this.toVariantDTO(row!);
  }

  async updateVariant(
    productId: string,
    variantId: string,
    input: UpdateProductVariantInput,
  ): Promise<ProductVariantDTO | null> {
    const values: Partial<typeof productVariants.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.title !== undefined) {
      values.title = input.title;
    }

    if (input.sku !== undefined) {
      values.sku = input.sku;
    }

    if (input.barcode !== undefined) {
      values.barcode = input.barcode;
    }

    if (input.options !== undefined) {
      values.options = input.options;
    }

    if (input.manageInventory !== undefined) {
      values.manageInventory = input.manageInventory;
    }

    if (input.allowBackorder !== undefined) {
      values.allowBackorder = input.allowBackorder;
    }

    if (input.variantRank !== undefined) {
      values.variantRank = input.variantRank;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await this.db
      .update(productVariants)
      .set(values)
      .where(
        and(
          eq(productVariants.id, variantId),
          eq(productVariants.productId, productId),
          isNull(productVariants.deletedAt),
        ),
      )
      .returning();

    return rows[0] ? this.toVariantDTO(rows[0]) : null;
  }

  async deleteVariant(productId: string, variantId: string): Promise<boolean> {
    const rows = await this.db
      .update(productVariants)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(productVariants.id, variantId),
          eq(productVariants.productId, productId),
          isNull(productVariants.deletedAt),
        ),
      )
      .returning({ id: productVariants.id });

    return rows.length > 0;
  }

  async listCollections(): Promise<ProductCollectionDTO[]> {
    const rows = await this.db
      .select()
      .from(productCollections)
      .where(isNull(productCollections.deletedAt));

    return rows.map((c) => ({
      id: c.id,
      title: c.title,
      handle: c.handle,
      metadata: c.metadata ?? null,
    }));
  }

  async createCollection(
    input: CreateProductCollectionInput & { handle: string },
  ): Promise<ProductCollectionDTO> {
    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(productCollections)
        .values({
          id: generateEntityId("pcol"),
          title: input.title,
          handle: input.handle,
          metadata: input.metadata ?? null,
        })
        .returning(),
    );

    return {
      id: row!.id,
      title: row!.title,
      handle: row!.handle,
      metadata: row!.metadata ?? null,
    };
  }

  async updateCollection(
    id: string,
    input: UpdateProductCollectionInput,
  ): Promise<ProductCollectionDTO | null> {
    const values: Partial<typeof productCollections.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.title !== undefined) {
      values.title = input.title;
    }

    if (input.handle !== undefined) {
      values.handle = input.handle;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await withPersistenceErrors(() =>
      this.db
        .update(productCollections)
        .set(values)
        .where(and(eq(productCollections.id, id), isNull(productCollections.deletedAt)))
        .returning(),
    );

    return rows[0]
      ? {
          id: rows[0].id,
          title: rows[0].title,
          handle: rows[0].handle,
          metadata: rows[0].metadata ?? null,
        }
      : null;
  }

  async deleteCollection(id: string): Promise<boolean> {
    const rows = await this.db
      .update(productCollections)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(productCollections.id, id), isNull(productCollections.deletedAt)))
      .returning({ id: productCollections.id });

    return rows.length > 0;
  }

  async listCategories(): Promise<ProductCategoryDTO[]> {
    const rows = await this.db
      .select()
      .from(productCategories)
      .where(isNull(productCategories.deletedAt))
      .orderBy(asc(productCategories.rank));

    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      handle: c.handle,
      parentCategoryId: c.parentCategoryId ?? null,
      rank: c.rank,
      isActive: c.isActive,
      isInternal: c.isInternal,
      metadata: c.metadata ?? null,
    }));
  }

  async createCategory(
    input: CreateProductCategoryInput & { handle: string },
  ): Promise<ProductCategoryDTO> {
    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(productCategories)
        .values({
          id: generateEntityId("pcat"),
          name: input.name,
          handle: input.handle,
          parentCategoryId: input.parentCategoryId ?? null,
          rank: input.rank ?? 0,
          isActive: input.isActive ?? true,
          isInternal: input.isInternal ?? false,
          metadata: input.metadata ?? null,
        })
        .returning(),
    );

    return {
      id: row!.id,
      name: row!.name,
      handle: row!.handle,
      parentCategoryId: row!.parentCategoryId ?? null,
      rank: row!.rank,
      isActive: row!.isActive,
      isInternal: row!.isInternal,
      metadata: row!.metadata ?? null,
    };
  }

  async updateCategory(
    id: string,
    input: UpdateProductCategoryInput,
  ): Promise<ProductCategoryDTO | null> {
    const values: Partial<typeof productCategories.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.name !== undefined) {
      values.name = input.name;
    }

    if (input.handle !== undefined) {
      values.handle = input.handle;
    }

    if (input.parentCategoryId !== undefined) {
      values.parentCategoryId = input.parentCategoryId;
    }

    if (input.rank !== undefined) {
      values.rank = input.rank;
    }

    if (input.isActive !== undefined) {
      values.isActive = input.isActive;
    }

    if (input.isInternal !== undefined) {
      values.isInternal = input.isInternal;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await withPersistenceErrors(() =>
      this.db
        .update(productCategories)
        .set(values)
        .where(and(eq(productCategories.id, id), isNull(productCategories.deletedAt)))
        .returning(),
    );

    return rows[0]
      ? {
          id: rows[0].id,
          name: rows[0].name,
          handle: rows[0].handle,
          parentCategoryId: rows[0].parentCategoryId ?? null,
          rank: rows[0].rank,
          isActive: rows[0].isActive,
          isInternal: rows[0].isInternal,
          metadata: rows[0].metadata ?? null,
        }
      : null;
  }

  async deleteCategory(id: string): Promise<boolean> {
    const rows = await this.db
      .update(productCategories)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(productCategories.id, id), isNull(productCategories.deletedAt)))
      .returning({ id: productCategories.id });

    return rows.length > 0;
  }

  async findCategoryIdsByProductIds(productIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();

    if (productIds.length === 0) {
      return map;
    }

    const rows = await this.db
      .select({
        productId: productCategoryProducts.productId,
        categoryId: productCategoryProducts.productCategoryId,
      })
      .from(productCategoryProducts)
      .where(inArray(productCategoryProducts.productId, productIds));

    for (const row of rows) {
      const existing = map.get(row.productId) ?? [];
      existing.push(row.categoryId);
      map.set(row.productId, existing);
    }

    return map;
  }
}
