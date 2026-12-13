import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { SalesChannelDTO, StockLocationDTO } from "@zay/types";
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
import { Link2, MapPin, Plus, ShoppingBag, Trash2, Unlink } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useProductsList } from "@/features/products/hooks/useProducts";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import {
  useSalesChannelMutations,
  useSalesChannelsList,
  useStockLocationMutations,
  useStockLocationsList,
} from "../hooks/useSettings";
import {
  type SalesChannelFormValues,
  type StockLocationFormValues,
  salesChannelFormSchema,
  stockLocationFormSchema,
} from "../schemas/settings.schema";

export function SalesChannelsSettingsPage() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [linkChannel, setLinkChannel] = useState<SalesChannelDTO | null>(null);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedProductOption, setSelectedProductOption] = useState<ComboboxOption | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const debouncedProductSearch = useDebouncedValue(productSearch.trim(), 250);

  const channelsQuery = useSalesChannelsList();
  const productsQuery = useProductsList(
    { q: debouncedProductSearch || undefined, limit: 20 },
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
    if (drawerOpen) {
      form.reset({ name: "", description: "", isDefault: false });
    }
  }, [drawerOpen, form]);

  async function onCreate(vals: SalesChannelFormValues) {
    await createMutation.mutateAsync({
      name: vals.name,
      description: vals.description || null,
      isDefault: vals.isDefault,
    });
    setDrawerOpen(false);
  }

  async function onLink() {
    if (!linkChannel || !selectedProductId) {
      return;
    }

    await linkProductMutation.mutateAsync({
      channelId: linkChannel.id,
      productId: selectedProductId,
    });
    setSelectedProductId("");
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

  const columns: DataTableColumn<SalesChannelDTO>[] = [
    {
      key: "name",
      header: "Sales Channel",
      render: (sc) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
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
      key: "status",
      header: "Status",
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
                setLinkChannel(sc);
                setSelectedProductId("");
                setSelectedProductOption(null);
                setProductSearch("");
              }}
            >
              <Link2 className="h-3.5 w-3.5" />
              Manage Products
            </Button>
            {!sc.isDefault && (
              <Button size="sm" variant="ghost" onClick={() => deleteMutation.mutate(sc.id)}>
                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            )}
          </div>
        </PermissionGate>
      ),
    },
  ];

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
              <p className="font-mono text-[11px] text-slate-400">{product.handle}</p>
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
            <Button onClick={() => setDrawerOpen(true)}>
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
        emptyTitle="No sales channels"
        emptyDescription="Create a sales channel to publish products."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create Sales Channel"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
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
          <Field label="Description">
            <Textarea rows={2} {...form.register("description")} />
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
        onClose={() => setLinkChannel(null)}
        title="Manage Channel Products"
        description={linkChannel ? `Channel: ${linkChannel.name}` : undefined}
        footer={
          <Button variant="secondary" onClick={() => setLinkChannel(null)}>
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
                  setSelectedProductId(nextId ?? "");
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

type StockLocationWithChannels = StockLocationDTO & { salesChannelIds?: string[] };

export function LocationsSettingsPage() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [linkLocationId, setLinkLocationId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState("");

  const locationsQuery = useStockLocationsList();
  const channelsQuery = useSalesChannelsList(true);
  const { createMutation, linkChannelMutation, unlinkChannelMutation, deleteMutation } =
    useStockLocationMutations();

  const locations = locationsQuery.data?.stock_locations ?? [];
  const allChannels = channelsQuery.data?.sales_channels ?? [];
  const channelById = new Map(allChannels.map((sc) => [sc.id, sc]));
  const linkLocation = linkLocationId
    ? (locations.find((loc) => loc.id === linkLocationId) ?? null)
    : null;
  const linkedChannelIds = linkLocation?.salesChannelIds ?? [];
  const linkedChannelIdSet = new Set(linkedChannelIds);

  const form = useForm<StockLocationFormValues>({
    resolver: zodResolver(stockLocationFormSchema),
    defaultValues: { name: "", address1: "", city: "", countryCode: "us" },
  });

  useEffect(() => {
    if (drawerOpen) {
      form.reset({ name: "", address1: "", city: "", countryCode: "us" });
    }
  }, [drawerOpen, form]);

  async function onCreate(vals: StockLocationFormValues) {
    await createMutation.mutateAsync({
      name: vals.name,
      address:
        vals.address1 && vals.city
          ? {
              address1: vals.address1,
              city: vals.city,
              countryCode: vals.countryCode.toLowerCase() || "us",
            }
          : null,
    });
    setDrawerOpen(false);
  }

  async function onLink() {
    if (!linkLocation || !selectedChannelId) {
      return;
    }

    await linkChannelMutation.mutateAsync({
      locationId: linkLocation.id,
      channelId: selectedChannelId,
    });
    setSelectedChannelId("");
  }

  async function onUnlink(channelId: string) {
    if (!linkLocation) {
      return;
    }

    await unlinkChannelMutation.mutateAsync({
      locationId: linkLocation.id,
      channelId,
    });
  }

  const columns: DataTableColumn<StockLocationWithChannels>[] = [
    {
      key: "name",
      header: "Warehouse / Location",
      render: (loc) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <MapPin className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-slate-900">{loc.name}</p>
            <p className="text-xs text-slate-500">
              {loc.address
                ? `${loc.address.address1}, ${loc.address.city} (${loc.address.countryCode.toUpperCase()})`
                : "No address set"}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "channels",
      header: "Sales Channels",
      render: (loc) => {
        const ids = loc.salesChannelIds ?? [];

        if (ids.length === 0) {
          return <span className="text-xs text-slate-400">Unassigned</span>;
        }

        return (
          <div className="flex flex-wrap gap-1.5">
            {ids.map((scId) => (
              <Badge key={scId} variant="neutral">
                {channelById.get(scId)?.name ?? scId}
              </Badge>
            ))}
          </div>
        );
      },
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (loc) => (
        <PermissionGate permission="inventory:write">
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setLinkLocationId(loc.id);
                setSelectedChannelId("");
              }}
            >
              <Link2 className="h-3.5 w-3.5" />
              Manage Channels
            </Button>
            <Button size="sm" variant="ghost" onClick={() => deleteMutation.mutate(loc.id)}>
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
        title="Stock Locations"
        description="Manage warehouses and fulfillment locations."
        actions={
          <PermissionGate permission="inventory:write">
            <Button onClick={() => setDrawerOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Location
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={locationsQuery.data?.stock_locations ?? []}
        columns={columns}
        rowKey={(l) => l.id}
        loading={locationsQuery.isLoading}
        error={locationsQuery.error}
        onRetry={() => void locationsQuery.refetch()}
        emptyTitle="No stock locations"
        emptyDescription="Add a warehouse location to track inventory."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add Stock Location"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="location-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Create Location"}
            </Button>
          </>
        }
      >
        <form
          id="location-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-4"
          noValidate
        >
          <Field label="Warehouse Name" required error={form.formState.errors.name?.message}>
            <Input {...form.register("name")} placeholder="e.g. Yangon Fulfillment Hub" />
          </Field>
          <Field label="Street Address">
            <Input {...form.register("address1")} placeholder="123 Industrial Zone" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="City">
              <Input {...form.register("city")} />
            </Field>
            <Field label="Country ISO2">
              <Input maxLength={2} {...form.register("countryCode")} />
            </Field>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(linkLocation)}
        onClose={() => setLinkLocationId(null)}
        title="Manage Sales Channels"
        description={linkLocation ? `Warehouse: ${linkLocation.name}` : undefined}
        footer={
          <Button variant="secondary" onClick={() => setLinkLocationId(null)}>
            Done
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="space-y-3">
            <Field label="Add Sales Channel to Warehouse">
              <Combobox
                aria-label="Add Sales Channel to Warehouse"
                value={selectedChannelId || null}
                onValueChange={(nextId) => setSelectedChannelId(nextId ?? "")}
                options={allChannels.map((sc) => {
                  const alreadyLinked = linkedChannelIdSet.has(sc.id);
                  return {
                    value: sc.id,
                    label: alreadyLinked ? `${sc.name} (already linked)` : sc.name,
                    disabled: alreadyLinked,
                  };
                })}
                placeholder="Search sales channels..."
                emptyMessage="No matching sales channels."
              />
            </Field>
            <Button
              size="sm"
              disabled={!selectedChannelId || linkChannelMutation.isPending}
              onClick={() => void onLink()}
            >
              <Link2 className="h-3.5 w-3.5" />
              {linkChannelMutation.isPending ? "Linking..." : "Link Channel"}
            </Button>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Linked Channels ({linkedChannelIds.length})
              </h3>
            </div>
            {linkedChannelIds.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-400">
                No sales channels linked to this warehouse yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                {linkedChannelIds.map((scId) => {
                  const sc = channelById.get(scId);
                  return (
                    <li
                      key={scId}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">{sc?.name ?? scId}</p>
                        {sc?.description && (
                          <p className="truncate text-[11px] text-slate-400">{sc.description}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {sc && <StatusBadge status={sc.isDisabled ? "disabled" : "active"} />}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={unlinkChannelMutation.isPending}
                          onClick={() => void onUnlink(scId)}
                        >
                          <Unlink className="h-3.5 w-3.5 text-rose-500" />
                          Unlink
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </Drawer>
    </div>
  );
}
