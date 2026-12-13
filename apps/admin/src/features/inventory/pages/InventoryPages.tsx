import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { InventoryItemDTO, ReservationItemDTO } from "@zay/types";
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
  Select,
} from "@zay/ui";
import { Boxes, Minus, Plus, Trash2, Warehouse } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { useProductsList } from "@/features/products/hooks/useProducts";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatDateTime } from "@/shared/lib/format";
import {
  useInventoryItems,
  useInventoryLocations,
  useInventoryMutations,
  useReservationMutations,
  useReservationsList,
} from "../hooks/useInventory";
import {
  type CreateInventoryItemFormValues,
  createInventoryItemFormSchema,
  type ReservationFormValues,
  reservationFormSchema,
  type StockLevelFormValues,
  stockLevelFormSchema,
} from "../schemas/inventory.schema";

export function InventoryPage() {
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [variantSearch, setVariantSearch] = useState("");
  const debouncedVariantSearch = useDebouncedValue(variantSearch.trim(), 250);
  const [selectedVariantOption, setSelectedVariantOption] = useState<ComboboxOption | null>(null);
  const [levelItem, setLevelItem] = useState<InventoryItemDTO | null>(null);

  const itemsQuery = useInventoryItems();
  const locationsQuery = useInventoryLocations();
  const productsQuery = useProductsList(
    { q: debouncedVariantSearch || undefined, limit: 20 },
    createOpen,
  );
  const { createItemMutation, upsertLevelMutation, adjustMutation, deleteMutation } =
    useInventoryMutations();

  const existingSkus = useMemo(() => {
    const skus = new Set<string>();

    for (const item of itemsQuery.data?.inventory_items ?? []) {
      if (item.sku) {
        skus.add(item.sku.trim().toLowerCase());
      }
    }

    return skus;
  }, [itemsQuery.data]);

  const variantRecords = useMemo(() => {
    const map = new Map<
      string,
      { variantId: string; title: string; sku: string; alreadyTracked: boolean }
    >();

    for (const product of productsQuery.data?.products ?? []) {
      for (const variant of product.variants) {
        const sku = variant.sku?.trim() ?? "";
        const alreadyTracked = sku.length > 0 && existingSkus.has(sku.toLowerCase());
        map.set(variant.id, {
          variantId: variant.id,
          title: `${product.title} (${variant.title})`,
          sku,
          alreadyTracked,
        });
      }
    }

    return map;
  }, [productsQuery.data, existingSkus]);

  const variantOptions = useMemo(
    () =>
      Array.from(variantRecords.values()).map((entry) => ({
        value: entry.variantId,
        label: entry.sku ? `${entry.title}` : `${entry.title} (no SKU)`,
        disabled: entry.alreadyTracked,
      })),
    [variantRecords],
  );

  const locations = locationsQuery.data?.stock_locations ?? [];
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l.name])), [locations]);
  const locationOptions = useMemo(
    () => locations.map((l) => ({ value: l.id, label: l.name })),
    [locations],
  );

  const filteredItems = useMemo(() => {
    const items = itemsQuery.data?.inventory_items ?? [];
    const q = search.trim().toLowerCase();

    if (!q) {
      return items;
    }

    return items.filter(
      (it) =>
        (it.sku ?? "").toLowerCase().includes(q) || (it.title ?? "").toLowerCase().includes(q),
    );
  }, [itemsQuery.data, search]);

  const itemForm = useForm<CreateInventoryItemFormValues>({
    resolver: zodResolver(createInventoryItemFormSchema),
    defaultValues: { variantId: "", title: "", sku: "", requiresShipping: true },
  });

  const levelForm = useForm<StockLevelFormValues>({
    resolver: zodResolver(stockLevelFormSchema),
    defaultValues: { locationId: "", stockedQuantity: 0, incomingQuantity: 0 },
  });

  useEffect(() => {
    if (createOpen) {
      itemForm.reset({ variantId: "", title: "", sku: "", requiresShipping: true });
      setVariantSearch("");
      setSelectedVariantOption(null);
    }
  }, [createOpen, itemForm]);

  useEffect(() => {
    if (levelItem) {
      const initialLocationId = levelItem.levels[0]?.locationId ?? locations[0]?.id ?? "";
      const existingLevel = levelItem.levels.find((lvl) => lvl.locationId === initialLocationId);
      levelForm.reset({
        locationId: initialLocationId,
        stockedQuantity: existingLevel?.stockedQuantity ?? 0,
        incomingQuantity: existingLevel?.incomingQuantity ?? 0,
      });
    }
  }, [levelForm, levelItem, locations]);

  async function onCreateItem(vals: CreateInventoryItemFormValues) {
    await createItemMutation.mutateAsync({
      title: vals.title || null,
      sku: vals.sku || null,
      requiresShipping: vals.requiresShipping,
      ...(vals.variantId ? { variantId: vals.variantId } : {}),
    });
    setCreateOpen(false);
  }

  async function onSaveLevel(vals: StockLevelFormValues) {
    if (!levelItem) {
      return;
    }

    await upsertLevelMutation.mutateAsync({ itemId: levelItem.id, ...vals });
    setLevelItem(null);
  }

  const columns: DataTableColumn<InventoryItemDTO>[] = [
    {
      key: "sku",
      header: "Item / SKU",
      render: (item) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Boxes className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-slate-900">{item.title ?? item.sku ?? item.id}</p>
            <p className="font-mono text-xs text-slate-500">{item.sku ?? "No SKU"}</p>
          </div>
        </div>
      ),
    },
    {
      key: "levels",
      header: "Warehouse Stock Levels",
      render: (item) =>
        item.levels.length === 0 ? (
          <span className="text-xs text-slate-400">No locations assigned</span>
        ) : (
          <div className="flex flex-wrap gap-2">
            {item.levels.map((lvl) => (
              <div
                key={lvl.id}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-slate-50 px-2.5 py-1 text-xs ring-1 ring-slate-200/70"
              >
                <Warehouse className="h-3 w-3 shrink-0 text-slate-400" />
                <span className="font-medium text-slate-700">
                  {locationMap.get(lvl.locationId) ?? lvl.locationId.slice(0, 8)}
                </span>
                <Badge variant={lvl.availableQuantity > 5 ? "success" : "warning"}>
                  {lvl.availableQuantity} avail / {lvl.stockedQuantity} stocked
                </Badge>
                {lvl.reservedQuantity > 0 && (
                  <span className="shrink-0 text-[11px] text-amber-600">
                    ({lvl.reservedQuantity} rsv)
                  </span>
                )}
                {lvl.incomingQuantity > 0 && (
                  <span className="shrink-0 text-[11px] text-indigo-600">
                    (+{lvl.incomingQuantity} incoming)
                  </span>
                )}
                <PermissionGate permission="inventory:write">
                  <div className="flex items-center gap-0.5 pl-1">
                    <button
                      type="button"
                      title="Decrease by 1"
                      onClick={() =>
                        adjustMutation.mutate({
                          itemId: item.id,
                          locationId: lvl.locationId,
                          delta: -1,
                        })
                      }
                      className="cursor-pointer rounded p-0.5 text-slate-500 hover:bg-slate-200"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Increase by 5"
                      onClick={() =>
                        adjustMutation.mutate({
                          itemId: item.id,
                          locationId: lvl.locationId,
                          delta: 5,
                        })
                      }
                      className="cursor-pointer rounded p-0.5 text-slate-500 hover:bg-slate-200"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </PermissionGate>
              </div>
            ))}
          </div>
        ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (item) => (
        <PermissionGate permission="inventory:write">
          <div className="flex items-center justify-end gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => setLevelItem(item)}>
              Set Stock
            </Button>
            <Button size="sm" variant="ghost" onClick={() => deleteMutation.mutate(item.id)}>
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
        title="Inventory"
        description="Track stock levels across warehouses."
        actions={
          <div className="flex items-center gap-2">
            <Link to="/inventory/reservations">
              <Button variant="secondary">Reservations</Button>
            </Link>
            <PermissionGate permission="inventory:write">
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                Add Inventory Item
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <DataTable
        rows={filteredItems}
        columns={columns}
        rowKey={(i) => i.id}
        loading={itemsQuery.isLoading}
        error={itemsQuery.error}
        onRetry={() => void itemsQuery.refetch()}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by SKU or title..."
        emptyTitle="No inventory items"
        emptyDescription="Add an item to track warehouse stock."
      />

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Inventory Item"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-inv-item-form"
              disabled={createItemMutation.isPending}
            >
              {createItemMutation.isPending ? "Creating..." : "Create Item"}
            </Button>
          </>
        }
      >
        <form
          id="create-inv-item-form"
          onSubmit={itemForm.handleSubmit(onCreateItem)}
          className="space-y-4"
          noValidate
        >
          <Field
            label="Product Variant"
            hint="Select a product variant to auto-fill Title and SKU and link stock automatically, or leave empty for a standalone item."
          >
            <Controller
              control={itemForm.control}
              name="variantId"
              render={({ field }) => (
                <Combobox
                  aria-label="Product Variant"
                  filterMode="server"
                  options={variantOptions}
                  selectedOption={selectedVariantOption}
                  loading={productsQuery.isFetching}
                  onInputValueChange={setVariantSearch}
                  value={field.value || null}
                  onValueChange={(nextVariantId) => {
                    field.onChange(nextVariantId ?? "");

                    if (!nextVariantId) {
                      setSelectedVariantOption(null);
                      return;
                    }

                    const matchedOption =
                      variantOptions.find((opt) => opt.value === nextVariantId) ?? null;
                    setSelectedVariantOption(matchedOption);
                    const selected = variantRecords.get(nextVariantId);

                    if (selected) {
                      itemForm.setValue("title", selected.title, { shouldDirty: true });

                      if (selected.sku) {
                        itemForm.setValue("sku", selected.sku, { shouldDirty: true });
                      }
                    }
                  }}
                  placeholder="Search product variants by title or SKU..."
                  emptyMessage="No matching product variants."
                />
              )}
            />
          </Field>
          <Field label="Title" error={itemForm.formState.errors.title?.message}>
            <Input {...itemForm.register("title")} placeholder="e.g. Heavyweight Tee — Black / L" />
          </Field>
          <Field label="SKU">
            <Input {...itemForm.register("sku")} placeholder="TEE-BLK-L" />
          </Field>
          <Controller
            control={itemForm.control}
            name="requiresShipping"
            render={({ field }) => (
              <Checkbox
                checked={field.value}
                onCheckedChange={field.onChange}
                label="Requires physical shipping"
              />
            )}
          />
        </form>
      </Drawer>

      <Drawer
        open={Boolean(levelItem)}
        onClose={() => setLevelItem(null)}
        title="Set Warehouse Stock Level"
        description={
          levelItem ? `Item: ${levelItem.title ?? levelItem.sku ?? levelItem.id}` : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setLevelItem(null)}>
              Cancel
            </Button>
            <Button type="submit" form="stock-level-form" disabled={upsertLevelMutation.isPending}>
              {upsertLevelMutation.isPending ? "Saving..." : "Save Stock Level"}
            </Button>
          </>
        }
      >
        <form
          id="stock-level-form"
          onSubmit={levelForm.handleSubmit(onSaveLevel)}
          className="space-y-4"
          noValidate
        >
          <Field
            label="Stock Location"
            required
            error={levelForm.formState.errors.locationId?.message}
          >
            <Controller
              control={levelForm.control}
              name="locationId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(nextLocationId) => {
                    field.onChange(nextLocationId);
                    const existingLevel = levelItem?.levels.find(
                      (lvl) => lvl.locationId === nextLocationId,
                    );
                    levelForm.setValue("stockedQuantity", existingLevel?.stockedQuantity ?? 0);
                    levelForm.setValue("incomingQuantity", existingLevel?.incomingQuantity ?? 0);
                  }}
                  options={locationOptions}
                  placeholder="Select warehouse..."
                />
              )}
            />
          </Field>
          <Field
            label="Stocked Quantity"
            hint="Physical units currently in this warehouse."
            error={levelForm.formState.errors.stockedQuantity?.message}
          >
            <Input type="number" min={0} {...levelForm.register("stockedQuantity")} />
          </Field>
          <Field
            label="Incoming Quantity"
            hint="Units ordered or in transit; not included in available stock until received."
            error={levelForm.formState.errors.incomingQuantity?.message}
          >
            <Input type="number" min={0} {...levelForm.register("incomingQuantity")} />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}

export function ReservationsPage() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [itemSearch, setItemSearch] = useState("");
  const debouncedItemSearch = useDebouncedValue(itemSearch.trim(), 250);
  const [selectedItemOption, setSelectedItemOption] = useState<ComboboxOption | null>(null);

  const resQuery = useReservationsList();
  const itemsQuery = useInventoryItems();
  const pickerItemsQuery = useInventoryItems(
    { q: debouncedItemSearch || undefined, limit: 20 },
    drawerOpen,
  );
  const locationsQuery = useInventoryLocations();
  const { createMutation, releaseMutation } = useReservationMutations();

  const items = itemsQuery.data?.inventory_items ?? [];
  const pickerItemOptions: ComboboxOption[] = (pickerItemsQuery.data?.inventory_items ?? []).map(
    (it) => ({
      value: it.id,
      label: it.sku ? `${it.title ?? it.sku} — ${it.sku}` : (it.title ?? it.id),
    }),
  );
  const locations = locationsQuery.data?.stock_locations ?? [];
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const locMap = useMemo(() => new Map(locations.map((l) => [l.id, l.name])), [locations]);

  const form = useForm<ReservationFormValues>({
    resolver: zodResolver(reservationFormSchema),
    defaultValues: {
      inventoryItemId: "",
      locationId: "",
      quantity: 1,
      description: "",
      allowBackorder: false,
    },
  });

  useEffect(() => {
    if (drawerOpen) {
      setItemSearch("");
      setSelectedItemOption(null);
      form.reset({
        inventoryItemId: "",
        locationId: locations[0]?.id ?? "",
        quantity: 1,
        description: "",
        allowBackorder: false,
      });
    }
  }, [drawerOpen, form, locations]);

  async function onCreate(vals: ReservationFormValues) {
    await createMutation.mutateAsync({
      ...vals,
      description: vals.description || null,
    });
    setDrawerOpen(false);
  }

  const columns: DataTableColumn<ReservationItemDTO>[] = [
    {
      key: "item",
      header: "Inventory Item",
      render: (r) => {
        const it = itemMap.get(r.inventoryItemId);
        return (
          <div>
            <p className="font-medium text-slate-900">
              {it?.title ?? it?.sku ?? r.inventoryItemId}
            </p>
            {r.description && <p className="text-xs text-slate-500">{r.description}</p>}
          </div>
        );
      },
    },
    {
      key: "location",
      header: "Location",
      render: (r) => (
        <span className="text-slate-700">{locMap.get(r.locationId) ?? r.locationId}</span>
      ),
    },
    {
      key: "quantity",
      header: "Reserved Qty",
      align: "right",
      render: (r) => <Badge variant="warning">{r.quantity} units</Badge>,
    },
    {
      key: "createdAt",
      header: "Created",
      render: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (
        <PermissionGate permission="inventory:write">
          <Button
            size="sm"
            variant="secondary"
            disabled={releaseMutation.isPending}
            onClick={() => releaseMutation.mutate(r.id)}
          >
            Release
          </Button>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reservations"
        description="View and manage reserved stock."
        actions={
          <PermissionGate permission="inventory:write">
            <Button onClick={() => setDrawerOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Reservation
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={resQuery.data?.reservations ?? []}
        columns={columns}
        rowKey={(r) => r.id}
        loading={resQuery.isLoading}
        error={resQuery.error}
        onRetry={() => void resQuery.refetch()}
        emptyTitle="No active reservations"
        emptyDescription="Reserved stock for active orders appears here."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create Stock Reservation"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="reservation-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Reserving..." : "Reserve Stock"}
            </Button>
          </>
        }
      >
        <form
          id="reservation-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-4"
          noValidate
        >
          <Field
            label="Inventory Item"
            required
            error={form.formState.errors.inventoryItemId?.message}
          >
            <Controller
              control={form.control}
              name="inventoryItemId"
              render={({ field }) => (
                <Combobox
                  aria-label="Inventory Item"
                  filterMode="server"
                  value={field.value || null}
                  selectedOption={selectedItemOption}
                  loading={pickerItemsQuery.isFetching}
                  onInputValueChange={setItemSearch}
                  onValueChange={(nextId) => {
                    field.onChange(nextId ?? "");
                    setSelectedItemOption(
                      nextId ? (pickerItemOptions.find((o) => o.value === nextId) ?? null) : null,
                    );
                  }}
                  options={pickerItemOptions}
                  placeholder="Search inventory items by title or SKU..."
                  emptyMessage="No matching inventory items."
                />
              )}
            />
          </Field>
          <Field label="Stock Location" required error={form.formState.errors.locationId?.message}>
            <Controller
              control={form.control}
              name="locationId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  options={locations.map((l) => ({ value: l.id, label: l.name }))}
                  placeholder="Select warehouse..."
                />
              )}
            />
          </Field>
          <Field label="Quantity" required error={form.formState.errors.quantity?.message}>
            <Input type="number" min={1} {...form.register("quantity")} />
          </Field>
          <Field label="Note / Description">
            <Input
              {...form.register("description")}
              placeholder="e.g. Reserved for VIP B2B order"
            />
          </Field>
          <Controller
            control={form.control}
            name="allowBackorder"
            render={({ field }) => (
              <Checkbox
                checked={field.value}
                onCheckedChange={field.onChange}
                label="Allow backorder if available stock is lower"
              />
            )}
          />
        </form>
      </Drawer>
    </div>
  );
}
