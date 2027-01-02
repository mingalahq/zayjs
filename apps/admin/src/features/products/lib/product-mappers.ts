import type { ProductStatus } from "@zay/types";
import { buildPricesPayload } from "../hooks/useActiveCurrencies";
import type { CreateProductFormValues, EditProductFormValues } from "../schemas/product-schema";

export const DEFAULT_PRODUCT_VALUES: CreateProductFormValues = {
  title: "",
  subtitle: "",
  description: "",
  thumbnail: "",
  status: "published",
  collectionId: "",
  categoryIds: [],
  salesChannelIds: [],
  variantTitle: "Default / M",
  sku: "",
  prices: {},
};

export interface CreateProductPayload {
  title: string;
  subtitle: string | null;
  description: string | null;
  thumbnail: string | null;
  status: "draft" | "published";
  autoCreateInventory: boolean;
  collectionId: string | null;
  categoryIds: string[];
  salesChannelIds: string[];
  variants: Array<{
    title: string;
    sku: string | null;
    prices: Array<{ currencyCode: string; amount: number }>;
  }>;
}

export interface EditProductPayload {
  title: string;
  subtitle: string | null;
  description: string | null;
  thumbnail: string | null;
  status: ProductStatus;
  collectionId: string | null;
  categoryIds: string[];
}

export function buildCreateProductPayload(values: CreateProductFormValues): CreateProductPayload {
  return {
    title: values.title,
    subtitle: values.subtitle || null,
    description: values.description || null,
    thumbnail: values.thumbnail || null,
    status: values.status,
    autoCreateInventory: true,
    collectionId: values.collectionId || null,
    categoryIds: values.categoryIds,
    salesChannelIds: values.salesChannelIds,
    variants: [
      {
        title: values.variantTitle,
        sku: values.sku || null,
        prices: buildPricesPayload(values.prices),
      },
    ],
  };
}

export function buildEditProductPayload(values: EditProductFormValues): EditProductPayload {
  return {
    title: values.title,
    subtitle: values.subtitle || null,
    description: values.description || null,
    thumbnail: values.thumbnail || null,
    status: values.status,
    collectionId: values.collectionId || null,
    categoryIds: values.categoryIds,
  };
}

export function buildCollectionOptions(
  collections: ReadonlyArray<{ id: string; title: string }>,
): Array<{ value: string; label: string }> {
  return [
    { value: "", label: "None" },
    ...collections.map((collection) => ({
      value: collection.id,
      label: collection.title,
    })),
  ];
}

export function extractPriceFieldErrors(
  priceErrors: Record<string, { message?: string } | undefined> | undefined,
): Record<string, string | undefined> {
  if (!priceErrors) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(priceErrors).map(([currencyCode, fieldError]) => [
      currencyCode,
      fieldError?.message,
    ]),
  );
}

export function toggleSelectionId(
  selectedIds: readonly string[],
  targetId: string,
  checked: boolean,
): string[] {
  if (checked) {
    return selectedIds.includes(targetId) ? [...selectedIds] : [...selectedIds, targetId];
  }

  return selectedIds.filter((id) => id !== targetId);
}

export function buildCollectionPayload(
  values: { title: string; handle?: string },
  editingId?: string,
) {
  return {
    id: editingId,
    title: values.title,
    handle: values.handle ? values.handle.toLowerCase() : undefined,
  };
}

export function buildCategoryPayload(
  values: {
    name: string;
    handle?: string;
    parentCategoryId: string;
    isActive: boolean;
    isInternal: boolean;
  },
  editingId?: string,
) {
  return {
    id: editingId,
    name: values.name,
    handle: values.handle ? values.handle.toLowerCase() : undefined,
    parentCategoryId: values.parentCategoryId || null,
    isActive: values.isActive,
    isInternal: values.isInternal,
  };
}

export function resolveCategoryNames(
  categoryIds: readonly string[] | undefined,
  categories: ReadonlyArray<{ id: string; name: string }>,
): string[] {
  if (!categoryIds || categoryIds.length === 0) {
    return [];
  }

  const nameById = new Map(categories.map((category) => [category.id, category.name]));
  return categoryIds
    .map((categoryId) => nameById.get(categoryId))
    .filter((name): name is string => Boolean(name));
}
