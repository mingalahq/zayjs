import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { type ProductsListParams, productsApi } from "../api/products.api";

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

  const channelsQuery = useQuery({
    queryKey: queryKeys.settings.salesChannels(),
    queryFn: productsApi.listSalesChannels,
    enabled,
  });

  return { collectionsQuery, channelsQuery };
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: productsApi.create,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
      toast.success("Product created successfully.");
    },
    onError: (err) =>
      toast.error("Unable to create product.", { description: getErrorMessage(err) }),
  });
}

export function useProductDetailActions(id: string) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.products.detail(id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
  };

  const updateMutation = useMutation({
    mutationFn: (payload: Parameters<typeof productsApi.update>[1]) =>
      productsApi.update(id, payload),
    onSuccess: () => {
      invalidate();
      toast.success("Product updated successfully.");
    },
    onError: (err) =>
      toast.error("Unable to update product.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => productsApi.delete(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: queryKeys.products.detail(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
      toast.success("Product deleted successfully.");
    },
    onError: (err) =>
      toast.error("Unable to delete product.", { description: getErrorMessage(err) }),
  });

  const addVariantMutation = useMutation({
    mutationFn: (payload: Parameters<typeof productsApi.addVariant>[1]) =>
      productsApi.addVariant(id, payload),
    onSuccess: () => {
      invalidate();
      toast.success("Variant added successfully.");
    },
    onError: (err) => toast.error("Unable to add variant.", { description: getErrorMessage(err) }),
  });

  const replacePricesMutation = useMutation({
    mutationFn: (vars: {
      variantId: string;
      prices: Array<{ currencyCode: string; amount: number }>;
    }) => productsApi.replaceVariantPrices(id, vars.variantId, vars.prices),
    onSuccess: () => {
      invalidate();
      toast.success("Variant prices updated successfully.");
    },
    onError: (err) =>
      toast.error("Unable to update variant prices.", {
        description: getErrorMessage(err),
      }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const saveMutation = useMutation({
    mutationFn: (vars: { id?: string; title: string; handle?: string }) => {
      const payload = { title: vars.title, ...(vars.handle ? { handle: vars.handle } : {}) };
      return vars.id
        ? productsApi.updateCollection(vars.id, payload)
        : productsApi.createCollection(payload);
    },
    onSuccess: (_, vars) => {
      toast.success(
        vars.id ? "Collection updated successfully." : "Collection created successfully.",
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections.all() });
    },
    onError: (err) =>
      toast.error("Unable to save collection.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: productsApi.deleteCollection,
    onSuccess: () => {
      toast.success("Collection deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections.all() });
    },
    onError: (err) =>
      toast.error("Unable to delete collection.", { description: getErrorMessage(err) }),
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
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const saveMutation = useMutation({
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
    onSuccess: (_, vars) => {
      toast.success(vars.id ? "Category updated successfully." : "Category created successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories.all() });
    },
    onError: (err) =>
      toast.error("Unable to save category.", { description: getErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: productsApi.deleteCategory,
    onSuccess: () => {
      toast.success("Category deleted successfully.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories.all() });
    },
    onError: (err) =>
      toast.error("Unable to delete category.", { description: getErrorMessage(err) }),
  });

  return { saveMutation, deleteMutation };
}
