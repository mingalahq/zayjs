import { zodResolver } from "@hookform/resolvers/zod";
import { IconPlus as Plus, IconTag as Tag, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import { Button, Card, Input, PageHeader } from "@zay/ui";
import { useForm } from "react-hook-form";
import {
  useCatalogTaxonomyMutations,
  useProductTypesAndTags,
} from "@/features/settings/hooks/useCatalogAndOperations";
import {
  type ProductTagFormValues,
  type ProductTypeFormValues,
  productTagFormSchema,
  productTypeFormSchema,
} from "@/features/settings/schemas/settings-schema";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { QueryErrorState } from "@/shared/components/QueryState";

export function CatalogTaxonomySettingsPage() {
  const confirm = useConfirm();

  const productTypeForm = useForm<ProductTypeFormValues>({
    resolver: zodResolver(productTypeFormSchema),
    defaultValues: { value: "" },
  });
  const productTagForm = useForm<ProductTagFormValues>({
    resolver: zodResolver(productTagFormSchema),
    defaultValues: { value: "" },
  });

  const { typesQuery, tagsQuery } = useProductTypesAndTags();
  const { createType, deleteType, createTag, deleteTag } = useCatalogTaxonomyMutations();

  const handleAddType = async (values: ProductTypeFormValues) => {
    await createType.mutateAsync(values.value);
    productTypeForm.reset();
  };

  const handleAddTag = async (values: ProductTagFormValues) => {
    await createTag.mutateAsync(values.value);
    productTagForm.reset();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product Types & Tags"
        description="Organize catalog products with reusable types and merchandising tags."
      />

      {typesQuery.isError || tagsQuery.isError ? (
        <QueryErrorState
          title="Unable to load product types and tags"
          error={typesQuery.error ?? tagsQuery.error}
          onRetry={() => {
            if (typesQuery.isError) {
              void typesQuery.refetch();
            }
            if (tagsQuery.isError) {
              void tagsQuery.refetch();
            }
          }}
        />
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Product Types</h2>
          <PermissionGate permission="products:write">
            <form
              onSubmit={productTypeForm.handleSubmit(handleAddType)}
              className="space-y-1.5"
              noValidate
            >
              <div className="flex gap-2">
                <Input
                  {...productTypeForm.register("value")}
                  aria-label="New product type name"
                  placeholder="e.g. Apparel, Accessories"
                />
                <Button
                  type="submit"
                  size="sm"
                  className="shrink-0"
                  disabled={createType.isPending}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
              {productTypeForm.formState.errors.value && (
                <p role="alert" className="text-xs text-rose-600">
                  {productTypeForm.formState.errors.value.message}
                </p>
              )}
            </form>
          </PermissionGate>
          <div className="flex flex-wrap gap-2">
            {(typesQuery.data?.product_types ?? []).map((t) => (
              <div
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
              >
                <span className="font-medium text-slate-800">{t.value}</span>
                <PermissionGate permission="products:write">
                  <button
                    type="button"
                    aria-label={`Delete product type ${t.value}`}
                    disabled={deleteType.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Product Type",
                        description: `Delete product type "${t.value}"?`,
                        confirmLabel: "Delete",
                        onConfirm: async () => {
                          await deleteType.mutateAsync(t.id);
                        },
                      });
                    }}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Product Tags</h2>
          <PermissionGate permission="products:write">
            <form
              onSubmit={productTagForm.handleSubmit(handleAddTag)}
              className="space-y-1.5"
              noValidate
            >
              <div className="flex gap-2">
                <Input
                  {...productTagForm.register("value")}
                  aria-label="New product tag name"
                  placeholder="e.g. Organic, Bestseller"
                />
                <Button type="submit" size="sm" className="shrink-0" disabled={createTag.isPending}>
                  <Tag className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
              {productTagForm.formState.errors.value && (
                <p role="alert" className="text-xs text-rose-600">
                  {productTagForm.formState.errors.value.message}
                </p>
              )}
            </form>
          </PermissionGate>
          <div className="flex flex-wrap gap-2">
            {(tagsQuery.data?.product_tags ?? []).map((t) => (
              <div
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
              >
                <span className="font-medium text-slate-800">{t.value}</span>
                <PermissionGate permission="products:write">
                  <button
                    type="button"
                    aria-label={`Delete product tag ${t.value}`}
                    disabled={deleteTag.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Product Tag",
                        description: `Delete product tag "${t.value}"?`,
                        confirmLabel: "Delete",
                        onConfirm: async () => {
                          await deleteTag.mutateAsync(t.id);
                        },
                      });
                    }}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
