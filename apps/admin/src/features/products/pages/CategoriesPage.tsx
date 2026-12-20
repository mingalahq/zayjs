import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconFolderOpen as FolderOpen,
  IconPlus as Plus,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { ProductCategoryDTO } from "@zay/types";
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
} from "@zay/ui";
import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { getSaveButtonLabel } from "@/shared/lib/button-label";
import { useCategoriesList, useCategoryMutations } from "../hooks/useProducts";
import { type CategoryFormValues, categoryFormSchema } from "../schemas/product.schema";

type CategoryOverlay = { type: "create" } | { type: "edit"; category: ProductCategoryDTO };

export function CategoriesPage() {
  const confirm = useConfirm();
  const list = useListParams();
  const overlay = useDisclosure<CategoryOverlay>();

  const isDrawerOpen = overlay.isOpen;
  const editing = overlay.data?.type === "edit" ? overlay.data.category : null;

  const { data, isLoading, error, refetch } = useCategoriesList({
    q: list.debouncedSearch,
    limit: DEFAULT_PAGE_SIZE,
    offset: list.offset,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const { saveMutation, deleteMutation } = useCategoryMutations();
  const categories = data?.product_categories ?? [];

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      name: "",
      handle: "",
      parentCategoryId: "",
      isActive: true,
      isInternal: false,
    },
  });

  useEffect(() => {
    if (!isDrawerOpen) {
      return;
    }

    reset({
      name: editing?.name ?? "",
      handle: editing?.handle ?? "",
      parentCategoryId: editing?.parentCategoryId ?? "",
      isActive: editing?.isActive ?? true,
      isInternal: editing?.isInternal ?? false,
    });
  }, [isDrawerOpen, editing, reset]);

  async function onSubmit(values: CategoryFormValues) {
    await saveMutation.mutateAsync({
      id: editing?.id,
      name: values.name,
      handle: values.handle ? values.handle.toLowerCase() : undefined,
      parentCategoryId: values.parentCategoryId || null,
      isActive: values.isActive,
      isInternal: values.isInternal,
    });
    overlay.close();
  }

  const parentOptions = [
    { value: "", label: "None (Top-level)" },
    ...categories.filter((c) => c.id !== editing?.id).map((c) => ({ value: c.id, label: c.name })),
  ];

  const openOverlay = overlay.open;
  const { mutateAsync: deleteCategoryAsync, isPending: isDeletingCategory } = deleteMutation;

  const columns = useMemo<DataTableColumn<ProductCategoryDTO>[]>(
    () => [
      {
        key: "name",
        header: "Category",
        sortable: true,
        maxWidth: 220,
        text: (cat) => cat.name,
        render: (cat) => {
          const parent = categories.find((c) => c.id === cat.parentCategoryId);
          return (
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                <FolderOpen className="h-4 w-4" />
              </div>
              <div>
                <p className="font-medium text-slate-900">{cat.name}</p>
                {parent && <p className="text-xs text-slate-400">Parent: {parent.name}</p>}
              </div>
            </div>
          );
        },
      },
      {
        key: "handle",
        header: "Handle",
        sortable: true,
        maxWidth: 180,
        text: (cat) => `/${cat.handle}`,
        render: (cat) => <span className="font-mono text-xs text-slate-500">/{cat.handle}</span>,
      },
      {
        key: "status",
        header: "Status",
        render: (cat) => <StatusBadge status={cat.isActive ? "active" : "draft"} />,
      },
      {
        key: "visibility",
        header: "Visibility",
        render: (cat) => (
          <Badge variant={cat.isInternal ? "warning" : "accent"}>
            {cat.isInternal ? "Internal" : "Public"}
          </Badge>
        ),
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (cat) => (
          <PermissionGate permission="products:write">
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openOverlay({ type: "edit", category: cat })}
              >
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete category ${cat.name}`}
                disabled={isDeletingCategory}
                onClick={() => {
                  void confirm({
                    title: "Delete Category",
                    description: `Delete "${cat.name}"? Products in this category will be unlinked. This cannot be undone.`,
                    confirmLabel: "Delete Category",
                    onConfirm: async () => {
                      await deleteCategoryAsync(cat.id);
                    },
                  });
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            </div>
          </PermissionGate>
        ),
      },
    ],
    [categories, confirm, deleteCategoryAsync, isDeletingCategory, openOverlay],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories"
        description="Organize products into categories."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={() => overlay.open({ type: "create" })}>
              <Plus className="h-4 w-4" />
              Create Category
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={categories}
        columns={columns}
        rowKey={(c) => c.id}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        count={data?.count}
        limit={DEFAULT_PAGE_SIZE}
        offset={list.offset}
        onPageChange={list.setOffset}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        searchableName="category name"
        emptyTitle="No categories yet"
        emptyDescription="Create a category to structure your catalog."
      />

      <Drawer
        open={isDrawerOpen}
        onClose={overlay.close}
        title={editing ? "Edit Category" : "Create Category"}
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="category-form" disabled={saveMutation.isPending}>
              {getSaveButtonLabel(saveMutation.isPending, Boolean(editing))}
            </Button>
          </>
        }
      >
        <form id="category-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <Field label="Name" required error={errors.name?.message}>
            <Input {...register("name")} placeholder="e.g. Apparel" />
          </Field>
          <Field
            label="Handle"
            hint="Optional lowercase kebab-case slug."
            error={errors.handle?.message}
          >
            <Input {...register("handle")} placeholder="apparel" />
          </Field>
          <Field label="Parent Category">
            <Controller
              control={control}
              name="parentCategoryId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  options={parentOptions}
                />
              )}
            />
          </Field>
          <div className="flex items-center gap-6 pt-1">
            <Controller
              control={control}
              name="isActive"
              render={({ field }) => (
                <Checkbox checked={field.value} onCheckedChange={field.onChange} label="Active" />
              )}
            />
            <Controller
              control={control}
              name="isInternal"
              render={({ field }) => (
                <Checkbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  label="Internal only"
                />
              )}
            />
          </div>
        </form>
      </Drawer>
    </div>
  );
}
