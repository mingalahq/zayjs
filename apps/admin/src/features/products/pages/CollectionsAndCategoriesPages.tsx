import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { ProductCategoryDTO, ProductCollectionDTO } from "@zay/types";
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
import { FolderOpen, Layers, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import {
  useCategoriesList,
  useCategoryMutations,
  useCollectionMutations,
  useCollectionsList,
} from "../hooks/useProducts";
import {
  type CategoryFormValues,
  type CollectionFormValues,
  categoryFormSchema,
  collectionFormSchema,
} from "../schemas/product.schema";

function getSaveButtonLabel(isPending: boolean, isEditing: boolean): string {
  if (isPending) {
    return "Saving...";
  }

  return isEditing ? "Save Changes" : "Create";
}

export function CollectionsPage() {
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<ProductCollectionDTO | null>(null);
  const debouncedSearch = useDebouncedValue(search, 250);

  const { data, isLoading, error, refetch } = useCollectionsList({
    q: debouncedSearch,
    limit: 20,
    offset,
  });
  const { saveMutation, deleteMutation } = useCollectionMutations();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CollectionFormValues>({
    resolver: zodResolver(collectionFormSchema),
    defaultValues: { title: "", handle: "" },
  });

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }

    reset({ title: editing?.title ?? "", handle: editing?.handle ?? "" });
  }, [drawerOpen, editing, reset]);

  async function onSubmit(values: CollectionFormValues) {
    await saveMutation.mutateAsync({
      id: editing?.id,
      title: values.title,
      handle: values.handle ? values.handle.toLowerCase() : undefined,
    });
    setDrawerOpen(false);
    setEditing(null);
  }

  const columns: DataTableColumn<ProductCollectionDTO>[] = [
    {
      key: "title",
      header: "Collection",
      render: (col) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Layers className="h-4 w-4" />
          </div>
          <span className="font-medium text-slate-900">{col.title}</span>
        </div>
      ),
    },
    {
      key: "handle",
      header: "Handle",
      render: (col) => <span className="font-mono text-xs text-slate-500">/{col.handle}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (col) => (
        <PermissionGate permission="products:write">
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setEditing(col);
                setDrawerOpen(true);
              }}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(col.id)}
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections"
        description="Group products into storefront collections."
        actions={
          <PermissionGate permission="products:write">
            <Button
              onClick={() => {
                setEditing(null);
                setDrawerOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Create Collection
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={data?.collections ?? []}
        columns={columns}
        rowKey={(c) => c.id}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        searchValue={search}
        onSearchChange={(q) => {
          setSearch(q);
          setOffset(0);
        }}
        searchPlaceholder="Search collections..."
        count={data?.count}
        limit={20}
        offset={offset}
        onPageChange={setOffset}
        emptyTitle="No collections yet"
        emptyDescription="Create a collection to organize products."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? "Edit Collection" : "Create Collection"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="collection-form" disabled={saveMutation.isPending}>
              {getSaveButtonLabel(saveMutation.isPending, Boolean(editing))}
            </Button>
          </>
        }
      >
        <form
          id="collection-form"
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-4"
          noValidate
        >
          <Field label="Title" required error={errors.title?.message}>
            <Input {...register("title")} placeholder="e.g. Summer Essentials" />
          </Field>
          <Field
            label="Handle"
            hint="Optional lowercase kebab-case slug."
            error={errors.handle?.message}
          >
            <Input {...register("handle")} placeholder="summer-essentials" />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}

export function CategoriesPage() {
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<ProductCategoryDTO | null>(null);
  const debouncedSearch = useDebouncedValue(search, 250);

  const { data, isLoading, error, refetch } = useCategoriesList({
    q: debouncedSearch,
    limit: 20,
    offset,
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
    if (!drawerOpen) {
      return;
    }

    reset({
      name: editing?.name ?? "",
      handle: editing?.handle ?? "",
      parentCategoryId: editing?.parentCategoryId ?? "",
      isActive: editing?.isActive ?? true,
      isInternal: editing?.isInternal ?? false,
    });
  }, [drawerOpen, editing, reset]);

  async function onSubmit(values: CategoryFormValues) {
    await saveMutation.mutateAsync({
      id: editing?.id,
      name: values.name,
      handle: values.handle ? values.handle.toLowerCase() : undefined,
      parentCategoryId: values.parentCategoryId || null,
      isActive: values.isActive,
      isInternal: values.isInternal,
    });
    setDrawerOpen(false);
    setEditing(null);
  }

  const parentOptions = [
    { value: "", label: "None (Top-level)" },
    ...categories.filter((c) => c.id !== editing?.id).map((c) => ({ value: c.id, label: c.name })),
  ];

  const columns: DataTableColumn<ProductCategoryDTO>[] = [
    {
      key: "name",
      header: "Category",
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
              onClick={() => {
                setEditing(cat);
                setDrawerOpen(true);
              }}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(cat.id)}
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories"
        description="Organize products into categories."
        actions={
          <PermissionGate permission="products:write">
            <Button
              onClick={() => {
                setEditing(null);
                setDrawerOpen(true);
              }}
            >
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
        searchValue={search}
        onSearchChange={(q) => {
          setSearch(q);
          setOffset(0);
        }}
        searchPlaceholder="Search categories..."
        count={data?.count}
        limit={20}
        offset={offset}
        onPageChange={setOffset}
        emptyTitle="No categories yet"
        emptyDescription="Create a category to structure your catalog."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? "Edit Category" : "Create Category"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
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
