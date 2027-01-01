import type {
  AddVariantRecordInput,
  ProductListFilters,
  ProductRepository,
} from "@zay/db/internal";
import {
  type CreateProductCategoryInput,
  type CreateProductCollectionInput,
  type CreateProductInput,
  createProductCategorySchema,
  createProductCollectionSchema,
  createProductSchema,
  createProductVariantSchema,
  type EventBusLike,
  type ProductCategoryDTO,
  type ProductCollectionDTO,
  type ProductDTO,
  type ProductVariantDTO,
  type RemoteQueryFindAllOptions,
  type UpdateProductCategoryInput,
  type UpdateProductCollectionInput,
  type UpdateProductInput,
  type UpdateProductVariantInput,
  updateProductCategorySchema,
  updateProductCollectionSchema,
  updateProductSchema,
  updateProductVariantSchema,
} from "@zay/types";
import { slugifyHandle } from "@zay/utils";
import { ConflictError } from "#http/utils";

const HANDLE_COLLISION_ATTEMPTS = 25;

export class ProductService {
  constructor(
    private readonly repo: ProductRepository,
    private readonly events?: EventBusLike,
  ) {}

  private async resolveUniqueHandle(
    kind: "product" | "collection" | "category",
    explicitHandle: string | undefined,
    fallbackTitle: string,
    excludeId?: string,
  ): Promise<string> {
    if (explicitHandle !== undefined) {
      const normalized = explicitHandle.trim().normalize("NFKC").toLowerCase();
      const taken = await this.repo.hasHandle(kind, normalized, excludeId);

      if (taken) {
        throw new ConflictError(`${kind} handle "${normalized}" is already in use.`);
      }

      return normalized;
    }

    const prefixByKind = {
      product: "item",
      collection: "collection",
      category: "category",
    } as const;
    const prefix = prefixByKind[kind];
    const base = slugifyHandle(fallbackTitle, prefix);

    if (!(await this.repo.hasHandle(kind, base, excludeId))) {
      return base;
    }

    for (let suffix = 2; suffix <= HANDLE_COLLISION_ATTEMPTS + 1; suffix++) {
      const candidate = `${base}-${suffix}`;

      if (!(await this.repo.hasHandle(kind, candidate, excludeId))) {
        return candidate;
      }
    }

    return `${base}-${Date.now().toString(36)}`;
  }

  list(filters?: ProductListFilters, options?: RemoteQueryFindAllOptions): Promise<ProductDTO[]> {
    return this.repo.list(filters, options);
  }

  listPaginated(
    filters: ProductListFilters & { ids?: string[]; q?: string; limit: number; offset: number },
  ): Promise<{ items: ProductDTO[]; count: number }> {
    return this.repo.listPaginated(filters);
  }

  retrieve(id: string): Promise<ProductDTO | null> {
    return this.repo.findById(id);
  }

  findByIds(ids: string[]): Promise<ProductDTO[]> {
    return this.repo.findByIds(ids);
  }

  findVariantsByIds(variantIds: string[]): Promise<ProductVariantDTO[]> {
    return this.repo.findVariantsByIds(variantIds);
  }

  async findCategoryIdsByProductIds(productIds: string[]): Promise<Map<string, string[]>> {
    if (!this.repo.findCategoryIdsByProductIds || productIds.length === 0) {
      return new Map();
    }

    return this.repo.findCategoryIdsByProductIds(productIds);
  }

  async create(rawInput: CreateProductInput): Promise<ProductDTO> {
    const parsed = createProductSchema.parse(rawInput);
    const handle = await this.resolveUniqueHandle("product", parsed.handle, parsed.title);

    return this.repo.create({ ...parsed, handle });
  }

  async update(id: string, rawInput: UpdateProductInput): Promise<ProductDTO | null> {
    const parsed = updateProductSchema.parse(rawInput);
    const handle =
      parsed.handle !== undefined
        ? await this.resolveUniqueHandle(
            "product",
            parsed.handle,
            parsed.title ?? parsed.handle,
            id,
          )
        : undefined;
    const updated = await this.repo.update(id, {
      ...parsed,
      ...(handle !== undefined ? { handle } : {}),
    });

    if (updated) {
      await this.events?.emit("product.updated", { productId: updated.id });
    }

    return updated;
  }

  hardDelete(id: string): Promise<boolean> {
    return this.repo.hardDelete(id);
  }

  async delete(id: string): Promise<boolean> {
    const deleted = await this.repo.softDelete(id);

    if (deleted) {
      await this.events?.emit("product.deleted", { productId: id });
    }

    return deleted;
  }

  // Variant CRUD
  async addVariant(productId: string, rawInput: AddVariantRecordInput): Promise<ProductVariantDTO> {
    const parsed = createProductVariantSchema.parse(rawInput);
    return this.repo.addVariant(productId, parsed);
  }

  async updateVariant(
    productId: string,
    variantId: string,
    rawInput: UpdateProductVariantInput,
  ): Promise<ProductVariantDTO | null> {
    const parsed = updateProductVariantSchema.parse(rawInput);
    return this.repo.updateVariant(productId, variantId, parsed);
  }

  deleteVariant(productId: string, variantId: string): Promise<boolean> {
    return this.repo.deleteVariant(productId, variantId);
  }

  // Collections CRUD
  listCollections(): Promise<ProductCollectionDTO[]> {
    return this.repo.listCollections();
  }

  async createCollection(rawInput: CreateProductCollectionInput): Promise<ProductCollectionDTO> {
    const parsed = createProductCollectionSchema.parse(rawInput);
    const handle = await this.resolveUniqueHandle("collection", parsed.handle, parsed.title);

    return this.repo.createCollection({ ...parsed, handle });
  }

  async updateCollection(
    id: string,
    rawInput: UpdateProductCollectionInput,
  ): Promise<ProductCollectionDTO | null> {
    const parsed = updateProductCollectionSchema.parse(rawInput);
    const handle =
      parsed.handle !== undefined
        ? await this.resolveUniqueHandle(
            "collection",
            parsed.handle,
            parsed.title ?? parsed.handle,
            id,
          )
        : undefined;

    return this.repo.updateCollection(id, {
      ...parsed,
      ...(handle !== undefined ? { handle } : {}),
    });
  }

  deleteCollection(id: string): Promise<boolean> {
    return this.repo.deleteCollection(id);
  }

  // Categories CRUD
  listCategories(): Promise<ProductCategoryDTO[]> {
    return this.repo.listCategories();
  }

  async createCategory(rawInput: CreateProductCategoryInput): Promise<ProductCategoryDTO> {
    const parsed = createProductCategorySchema.parse(rawInput);
    const handle = await this.resolveUniqueHandle("category", parsed.handle, parsed.name);

    return this.repo.createCategory({ ...parsed, handle });
  }

  async updateCategory(
    id: string,
    rawInput: UpdateProductCategoryInput,
  ): Promise<ProductCategoryDTO | null> {
    const parsed = updateProductCategorySchema.parse(rawInput);
    const handle =
      parsed.handle !== undefined
        ? await this.resolveUniqueHandle(
            "category",
            parsed.handle,
            parsed.name ?? parsed.handle,
            id,
          )
        : undefined;

    return this.repo.updateCategory(id, {
      ...parsed,
      ...(handle !== undefined ? { handle } : {}),
    });
  }

  deleteCategory(id: string): Promise<boolean> {
    return this.repo.deleteCategory(id);
  }
}
