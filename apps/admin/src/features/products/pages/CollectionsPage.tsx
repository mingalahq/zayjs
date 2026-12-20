import { zodResolver } from "@hookform/resolvers/zod";
import { IconStack2 as Layers, IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { ProductCollectionDTO } from "@zay/types";
import { Button, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { getSaveButtonLabel } from "@/shared/lib/button-label";
import { useCollectionMutations, useCollectionsList } from "../hooks/useProducts";
import { type CollectionFormValues, collectionFormSchema } from "../schemas/product.schema";

type CollectionOverlay = { type: "create" } | { type: "edit"; collection: ProductCollectionDTO };

export function CollectionsPage() {
  const confirm = useConfirm();
  const list = useListParams();
  const overlay = useDisclosure<CollectionOverlay>();

  const isDrawerOpen = overlay.isOpen;
  const editing = overlay.data?.type === "edit" ? overlay.data.collection : null;

  const { data, isLoading, error, refetch } = useCollectionsList({
    q: list.debouncedSearch,
    limit: DEFAULT_PAGE_SIZE,
    offset: list.offset,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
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
    if (!isDrawerOpen) {
      return;
    }

    reset({ title: editing?.title ?? "", handle: editing?.handle ?? "" });
  }, [isDrawerOpen, editing, reset]);

  async function onSubmit(values: CollectionFormValues) {
    await saveMutation.mutateAsync({
      id: editing?.id,
      title: values.title,
      handle: values.handle ? values.handle.toLowerCase() : undefined,
    });
    overlay.close();
  }

  const openOverlay = overlay.open;
  const { mutateAsync: deleteCollectionAsync, isPending: isDeletingCollection } = deleteMutation;

  const columns = useMemo<DataTableColumn<ProductCollectionDTO>[]>(
    () => [
      {
        key: "title",
        header: "Collection",
        sortable: true,
        maxWidth: 220,
        text: (col) => col.title,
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
        sortable: true,
        maxWidth: 180,
        text: (col) => `/${col.handle}`,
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
                onClick={() => openOverlay({ type: "edit", collection: col })}
              >
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete collection ${col.title}`}
                disabled={isDeletingCollection}
                onClick={() => {
                  void confirm({
                    title: "Delete Collection",
                    description: `Delete "${col.title}"? Products in this collection will be unlinked. This cannot be undone.`,
                    confirmLabel: "Delete Collection",
                    onConfirm: async () => {
                      await deleteCollectionAsync(col.id);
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
    [confirm, deleteCollectionAsync, isDeletingCollection, openOverlay],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections"
        description="Group products into storefront collections."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={() => overlay.open({ type: "create" })}>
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
        count={data?.count}
        limit={DEFAULT_PAGE_SIZE}
        offset={list.offset}
        onPageChange={list.setOffset}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        searchableName="collection name"
        emptyTitle="No collections yet"
        emptyDescription="Create a collection to organize products."
      />

      <Drawer
        open={isDrawerOpen}
        onClose={overlay.close}
        title={editing ? "Edit Collection" : "Create Collection"}
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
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
