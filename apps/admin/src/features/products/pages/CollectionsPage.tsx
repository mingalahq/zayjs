import { zodResolver } from "@hookform/resolvers/zod";
import { IconPencil as Pencil, IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import type { ProductCollectionDTO } from "@zay/types";
import { Button, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { useCallback, useMemo } from "react";
import { useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { useCollectionMutations, useCollectionsList } from "../hooks/useProducts";
import { type CollectionFormValues, collectionFormSchema } from "../schemas/product-schema";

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

  const openCollectionDrawer = useCallback(
    (collection?: ProductCollectionDTO) => {
      reset({ title: collection?.title ?? "", handle: collection?.handle ?? "" });
      overlay.open(collection ? { type: "edit", collection } : { type: "create" });
    },
    [overlay.open, reset],
  );

  const handleSave = async (values: CollectionFormValues) => {
    await saveMutation.mutateAsync({
      id: editing?.id,
      title: values.title,
      handle: values.handle ? values.handle.toLowerCase() : undefined,
    });
    overlay.close();
  };

  const { mutateAsync: deleteCollectionAsync, isPending: isDeletingCollection } = deleteMutation;

  const columns = useMemo<DataTableColumn<ProductCollectionDTO>[]>(
    () => [
      {
        key: "title",
        header: "Collection",
        sortable: true,
        maxWidth: 220,
        text: (col) => col.title,
        render: (col) => <span className="font-medium text-slate-900">{col.title}</span>,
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
            <RowActionsMenu
              ariaLabel={`Actions for collection ${col.title}`}
              groups={[
                [
                  {
                    label: "Edit",
                    icon: <Pencil className="h-3.5 w-3.5" />,
                    onSelect: () => openCollectionDrawer(col),
                  },
                ],
                [
                  {
                    disabled: isDeletingCollection,
                    destructive: true,
                    label: "Delete",
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    onSelect: () => {
                      void confirm({
                        title: "Delete Collection",
                        description: `Delete "${col.title}"? Products in this collection will be unlinked. This cannot be undone.`,
                        confirmLabel: "Delete",
                        onConfirm: async () => {
                          await deleteCollectionAsync(col.id);
                        },
                      });
                    },
                  },
                ],
              ]}
            />
          </PermissionGate>
        ),
      },
    ],
    [confirm, deleteCollectionAsync, isDeletingCollection, openCollectionDrawer],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections"
        description="Group products into storefront collections."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={() => openCollectionDrawer()}>
              <Plus className="h-4 w-4" />
              Create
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
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="collection-form"
          onSubmit={handleSubmit(handleSave)}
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
