import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { type ProductsListParams, productsApi } from "../api/products-api";

export function useProductsList(params: ProductsListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.products.list(params as Record<string, unknown>),
    queryFn: () => productsApi.list(params),
    enabled,
  });
}

export function useProductDetail(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.products.detail(id ?? ""),
    queryFn: () => productsApi.retrieve(id!),
    enabled: Boolean(id),
  });
}

export function useProductFormOptions(enabled: boolean) {
  const collectionsQuery = useQuery({
    queryKey: queryKeys.collections.list({ limit: 100 }),
    queryFn: () => productsApi.listCollections({ limit: 100 }),
    enabled,
  });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories.list({ limit: 100 }),
    queryFn: () => productsApi.listCategories({ limit: 100 }),
    enabled,
  });

  const channelsQuery = useQuery({
    queryKey: queryKeys.settings.salesChannels(),
    queryFn: productsApi.listSalesChannels,
    enabled,
  });

  return { collectionsQuery, categoriesQuery, channelsQuery };
}

export function useCreateProduct() {
  return useAppMutation({
    mutationFn: productsApi.create,
    invalidateKeys: [queryKeys.products.all(), queryKeys.inventory.all()],
    successMessage: "Product created successfully.",
    errorMessage: "Unable to create product.",
  });
}

export function useProductDetailActions(id: string) {
  const queryClient = useQueryClient();
  const detailAndAll = [queryKeys.products.detail(id), queryKeys.products.all()];

  const updateMutation = useAppMutation({
    mutationFn: (payload: Parameters<typeof productsApi.update>[1]) =>
      productsApi.update(id, payload),
    invalidateKeys: detailAndAll,
    successMessage: "Product updated successfully.",
    errorMessage: "Unable to update product.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: () => productsApi.delete(id),
    invalidateKeys: [queryKeys.products.all(), queryKeys.inventory.all()],
    successMessage: "Product deleted successfully.",
    errorMessage: "Unable to delete product.",
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: queryKeys.products.detail(id) });
    },
  });

  const addVariantMutation = useAppMutation({
    mutationFn: (payload: Parameters<typeof productsApi.addVariant>[1]) =>
      productsApi.addVariant(id, payload),
    invalidateKeys: detailAndAll,
    successMessage: "Variant added successfully.",
    errorMessage: "Unable to add variant.",
  });

  const replacePricesMutation = useAppMutation({
    mutationFn: (vars: {
      variantId: string;
      prices: Array<{ currencyCode: string; amount: number }>;
    }) => productsApi.replaceVariantPrices(id, vars.variantId, vars.prices),
    invalidateKeys: [...detailAndAll, queryKeys.auditLogs.all()],
    successMessage: "Variant prices updated successfully.",
    errorMessage: "Unable to update variant prices.",
  });

  return {
    updateMutation,
    deleteMutation,
    addVariantMutation,
    replacePricesMutation,
  };
}

export function useCollectionsList(params: {
  q?: string;
  limit?: number;
  offset?: number;
  sort?: string;
  direction?: "asc" | "desc";
}) {
  return useQuery({
    queryKey: queryKeys.collections.list(params as Record<string, unknown>),
    queryFn: () => productsApi.listCollections(params),
  });
}

export function useCollectionMutations() {
  const invalidateKeys = [queryKeys.collections.all()];

  const saveMutation = useAppMutation({
    mutationFn: (vars: { id?: string; title: string; handle?: string }) => {
      const payload = { title: vars.title, ...(vars.handle ? { handle: vars.handle } : {}) };
      return vars.id
        ? productsApi.updateCollection(vars.id, payload)
        : productsApi.createCollection(payload);
    },
    invalidateKeys,
    successMessage: (_, vars) =>
      vars.id ? "Collection updated successfully." : "Collection created successfully.",
    errorMessage: "Unable to save collection.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: productsApi.deleteCollection,
    invalidateKeys,
    successMessage: "Collection deleted successfully.",
    errorMessage: "Unable to delete collection.",
  });

  return { saveMutation, deleteMutation };
}

export function useCategoriesList(params: {
  q?: string;
  limit?: number;
  offset?: number;
  sort?: string;
  direction?: "asc" | "desc";
}) {
  return useQuery({
    queryKey: queryKeys.categories.list(params as Record<string, unknown>),
    queryFn: () => productsApi.listCategories(params),
  });
}

export function useCategoryMutations() {
  const invalidateKeys = [queryKeys.categories.all()];

  const saveMutation = useAppMutation({
    mutationFn: (vars: {
      id?: string;
      name: string;
      handle?: string;
      parentCategoryId: string | null;
      isActive: boolean;
      isInternal: boolean;
    }) => {
      const { id, ...payload } = vars;
      return id ? productsApi.updateCategory(id, payload) : productsApi.createCategory(payload);
    },
    invalidateKeys,
    successMessage: (_, vars) =>
      vars.id ? "Category updated successfully." : "Category created successfully.",
    errorMessage: "Unable to save category.",
  });

  const deleteMutation = useAppMutation({
    mutationFn: productsApi.deleteCategory,
    invalidateKeys,
    successMessage: "Category deleted successfully.",
    errorMessage: "Unable to delete category.",
  });

  return { saveMutation, deleteMutation };
}
