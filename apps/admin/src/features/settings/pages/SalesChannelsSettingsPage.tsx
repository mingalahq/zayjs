import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconLink as Link2,
  IconPlus as Plus,
  IconShoppingBag as ShoppingBag,
  IconTrash as Trash2,
  IconUnlink as Unlink,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { SalesChannelDTO } from "@zay/types";
import {
  Badge,
  Button,
  Checkbox,
  Combobox,
  type ComboboxOption,
  Drawer,
  Field,
  Input,
  PageHeader,
  StatusBadge,
  Textarea,
} from "@zay/ui";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useProductsList } from "@/features/products/hooks/useProducts";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { useSalesChannelMutations, useSalesChannelsList } from "../hooks/useSettings";
import { type SalesChannelFormValues, salesChannelFormSchema } from "../schemas/settings.schema";

type SalesChannelOverlay = { type: "create" } | { type: "link-products"; channel: SalesChannelDTO };

export function SalesChannelsSettingsPage() {
  const confirm = useConfirm();
  const overlay = useDisclosure<SalesChannelOverlay>();
  const list = useListParams();
  const [selectedProductOption, setSelectedProductOption] = useState<ComboboxOption | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const debouncedProductSearch = useDebouncedValue(productSearch.trim(), 250);

  const activeOverlay = overlay.data;
  const isCreateOpen = activeOverlay?.type === "create";
  const linkChannel = activeOverlay?.type === "link-products" ? activeOverlay.channel : null;
  const selectedProductId = selectedProductOption?.value ?? "";

  const channelsQuery = useSalesChannelsList(true, {
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const productsQuery = useProductsList(
    { q: debouncedProductSearch || undefined, limit: DEFAULT_PAGE_SIZE },
    Boolean(linkChannel),
  );
  const linkedProductsQuery = useProductsList(
    { salesChannelId: linkChannel?.id, limit: 50 },
    Boolean(linkChannel),
  );
  const { createMutation, linkProductMutation, unlinkProductMutation, deleteMutation } =
    useSalesChannelMutations();

  const linkedProducts = linkedProductsQuery.data?.products ?? [];
  const linkedProductIds = new Set(linkedProducts.map((p) => p.id));

  const form = useForm<SalesChannelFormValues>({
    resolver: zodResolver(salesChannelFormSchema),
    defaultValues: { name: "", description: "", isDefault: false },
  });

  useEffect(() => {
    if (isCreateOpen) {
      form.reset({ name: "", description: "", isDefault: false });
    }
  }, [isCreateOpen, form]);

  async function onCreate(vals: SalesChannelFormValues) {
    await createMutation.mutateAsync({
      name: vals.name,
      description: vals.description || null,
      isDefault: vals.isDefault,
    });
    overlay.close();
  }

  async function onLink() {
    if (!linkChannel || !selectedProductId) {
      return;
    }

    await linkProductMutation.mutateAsync({
      channelId: linkChannel.id,
      productId: selectedProductId,
    });
    setSelectedProductOption(null);
    setProductSearch("");
  }

  async function onUnlink(productId: string) {
    if (!linkChannel) {
      return;
    }

    await unlinkProductMutation.mutateAsync({
      channelId: linkChannel.id,
      productId,
    });
  }

  const openOverlay = overlay.open;
  const { mutateAsync: deleteChannelAsync, isPending: isDeletingChannel } = deleteMutation;

  const columns = useMemo<DataTableColumn<SalesChannelDTO>[]>(
    () => [
      {
        key: "name",
        header: "Sales Channel",
        sortable: true,
        maxWidth: 220,
        text: (sc) => (sc.description ? `${sc.name} - ${sc.description}` : sc.name),
        render: (sc) => (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div>
              <p className="font-medium text-slate-900">{sc.name}</p>
              {sc.description && <p className="text-xs text-slate-500">{sc.description}</p>}
            </div>
          </div>
        ),
      },
      {
        key: "isDisabled",
        header: "Status",
        sortable: true,
        render: (sc) => (
          <div className="flex gap-1.5">
            <StatusBadge status={sc.isDisabled ? "inactive" : "active"} />
            {sc.isDefault && <Badge variant="accent">Default</Badge>}
          </div>
        ),
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (sc) => (
          <PermissionGate permission="products:write">
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setSelectedProductOption(null);
                  setProductSearch("");
                  openOverlay({ type: "link-products", channel: sc });
                }}
              >
                <Link2 className="h-3.5 w-3.5" />
                Manage Products
              </Button>
              {!sc.isDefault && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete sales channel ${sc.name}`}
                  disabled={isDeletingChannel}
                  onClick={() => {
                    void confirm({
                      title: "Delete Sales Channel",
                      description: `Delete "${sc.name}"? Products linked to this channel will no longer be published through it.`,
                      confirmLabel: "Delete Channel",
                      onConfirm: async () => {
                        await deleteChannelAsync(sc.id);
                      },
                    });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                </Button>
              )}
            </div>
          </PermissionGate>
        ),
      },
    ],
    [confirm, deleteChannelAsync, isDeletingChannel, openOverlay],
  );

  const renderLinkedProducts = () => {
    if (linkedProductsQuery.isLoading) {
      return <p className="text-xs text-slate-400">Loading linked products...</p>;
    }

    if (linkedProducts.length === 0) {
      return (
        <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-400">
          No products linked to this sales channel yet.
        </p>
      );
    }

    return (
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
        {linkedProducts.map((product) => (
          <li
            key={product.id}
            className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-slate-900">{product.title}</p>
              <p className="truncate font-mono text-[11px] text-slate-400">{product.handle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <StatusBadge status={product.status} />
              <Button
                size="sm"
                variant="ghost"
                disabled={unlinkProductMutation.isPending}
                onClick={() => void onUnlink(product.id)}
              >
                <Unlink className="h-3.5 w-3.5 text-rose-500" />
                Unlink
              </Button>
            </div>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Channels"
        description="Choose where products are sold."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={() => overlay.open({ type: "create" })}>
              <Plus className="h-4 w-4" />
              Create Channel
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={channelsQuery.data?.sales_channels ?? []}
        columns={columns}
        rowKey={(s) => s.id}
        loading={channelsQuery.isLoading}
        error={channelsQuery.error}
        onRetry={() => void channelsQuery.refetch()}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="sales channel"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No sales channels"
        emptyDescription="Create a sales channel to publish products."
      />

      <Drawer
        open={isCreateOpen}
        onClose={overlay.close}
        title="Create Sales Channel"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="sales-channel-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create Channel"}
            </Button>
          </>
        }
      >
        <form
          id="sales-channel-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-4"
          noValidate
        >
          <Field label="Channel Name" required error={form.formState.errors.name?.message}>
            <Input {...form.register("name")} placeholder="e.g. Mobile App Storefront" />
          </Field>
          <Field label="Description" htmlFor="sales-channel-description">
            <Textarea id="sales-channel-description" rows={2} {...form.register("description")} />
          </Field>
          <Controller
            control={form.control}
            name="isDefault"
            render={({ field }) => (
              <Checkbox
                checked={field.value}
                onCheckedChange={field.onChange}
                label="Set as default channel"
              />
            )}
          />
        </form>
      </Drawer>

      <Drawer
        open={Boolean(linkChannel)}
        onClose={overlay.close}
        title="Manage Channel Products"
        description={linkChannel ? `Channel: ${linkChannel.name}` : undefined}
        footer={
          <Button variant="secondary" onClick={overlay.close}>
            Done
          </Button>
        }
      >
        <div className="space-y-6">
          <div className="space-y-3">
            <Field label="Add Product to Channel">
              <Combobox
                aria-label="Add Product to Channel"
                filterMode="server"
                value={selectedProductId || null}
                selectedOption={selectedProductOption}
                loading={productsQuery.isFetching}
                onInputValueChange={setProductSearch}
                onValueChange={(nextId) => {
                  const matched = (productsQuery.data?.products ?? []).find((p) => p.id === nextId);
                  setSelectedProductOption(
                    matched ? { value: matched.id, label: matched.title } : null,
                  );
                }}
                options={(productsQuery.data?.products ?? []).map((p) => {
                  const alreadyLinked = linkedProductIds.has(p.id);
                  return {
                    value: p.id,
                    label: alreadyLinked ? `${p.title} (already linked)` : p.title,
                    disabled: alreadyLinked,
                  };
                })}
                placeholder="Search products by title or SKU..."
                emptyMessage="No matching products."
              />
            </Field>
            <Button
              size="sm"
              disabled={!selectedProductId || linkProductMutation.isPending}
              onClick={() => void onLink()}
            >
              <Link2 className="h-3.5 w-3.5" />
              {linkProductMutation.isPending ? "Linking..." : "Link Product"}
            </Button>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Linked Products ({linkedProductsQuery.data?.count ?? linkedProducts.length})
              </h3>
            </div>
            {renderLinkedProducts()}
          </div>
        </div>
      </Drawer>
    </div>
  );
}
