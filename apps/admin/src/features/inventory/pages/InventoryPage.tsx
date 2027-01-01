import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconPackages as Boxes,
  IconMinus as Minus,
  IconPlus as Plus,
  IconTrash as Trash2,
  IconBuildingWarehouse as Warehouse,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { InventoryItemDTO } from "@zay/types";
import { Button, Drawer, Field, IconButton, Input, PageHeader, Select } from "@zay/ui";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { CREATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { CreateInventoryItemDrawer } from "../components/CreateInventoryItemDrawer";
import {
  useInventoryItems,
  useInventoryLocations,
  useInventoryMutations,
} from "../hooks/useInventory";
import {
  type CreateInventoryItemFormValues,
  type StockLevelFormValues,
  stockLevelFormSchema,
} from "../schemas/inventory-schema";

type InventoryOverlay = { type: "create" } | { type: "level"; item: InventoryItemDTO };

const INVENTORY_FILTER_KEYS = ["location_id", ...CREATED_DATE_FILTER_KEYS] as const;

export function InventoryPage() {
  const list = useListParams();
  const overlay = useDisclosure<InventoryOverlay>();

  const locationFilter = list.getFilter("location_id");
  const createdPreset = list.getFilter("created_preset");
  const createdAfter = list.getFilter("created_after");
  const createdBefore = list.getFilter("created_before");

  const isCreateOpen = overlay.isOpen && overlay.data?.type === "create";
  const levelItem = overlay.isOpen && overlay.data?.type === "level" ? overlay.data.item : null;

  const itemsQuery = useInventoryItems({
    q: list.debouncedSearch || undefined,
    locationId: locationFilter || undefined,
    createdAfter: createdAfter || undefined,
    createdBefore: createdBefore || undefined,
    limit: DEFAULT_PAGE_SIZE,
    offset: list.offset,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const locationsQuery = useInventoryLocations();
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

  const locations = locationsQuery.data?.stock_locations ?? [];
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l.name])), [locations]);
  const locationOptions = useMemo(
    () => locations.map((l) => ({ value: l.id, label: l.name })),
    [locations],
  );

  const filterDefinitions = useMemo<DataTableFilterDefinition[]>(
    () => [
      {
        key: "location_id",
        label: "Warehouse",
        type: "select",
        options: locationOptions,
        searchable: true,
      },
      { key: "created", label: "Created", type: "date-range" },
    ],
    [locationOptions],
  );

  const filterValues = {
    location_id: locationFilter,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
  };

  const confirm = useConfirm();
  const levelForm = useForm<StockLevelFormValues>({
    resolver: zodResolver(stockLevelFormSchema),
    defaultValues: { locationId: "", stockedQuantity: 0, incomingQuantity: 0 },
  });

  const lastOpenedLevelItemIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!levelItem) {
      lastOpenedLevelItemIdRef.current = null;
      return;
    }

    if (lastOpenedLevelItemIdRef.current === levelItem.id) {
      return;
    }

    lastOpenedLevelItemIdRef.current = levelItem.id;
    const initialLocationId = levelItem.levels[0]?.locationId ?? locations[0]?.id ?? "";
    const existingLevel = levelItem.levels.find((lvl) => lvl.locationId === initialLocationId);
    levelForm.reset({
      locationId: initialLocationId,
      stockedQuantity: existingLevel?.stockedQuantity ?? 0,
      incomingQuantity: existingLevel?.incomingQuantity ?? 0,
    });
  }, [levelForm, levelItem, locations]);

  async function onCreateItem(vals: CreateInventoryItemFormValues) {
    await createItemMutation.mutateAsync({
      title: vals.title || null,
      sku: vals.sku || null,
      requiresShipping: vals.requiresShipping,
      ...(vals.variantId ? { variantId: vals.variantId } : {}),
    });
    overlay.close();
  }

  async function onSaveLevel(vals: StockLevelFormValues) {
    if (!levelItem) {
      return;
    }

    await upsertLevelMutation.mutateAsync({ itemId: levelItem.id, ...vals });
    overlay.close();
  }

  const { mutate: adjustStock } = adjustMutation;
  const { mutate: deleteItem } = deleteMutation;
  const openOverlay = overlay.open;

  const handleDeleteItem = useCallback(
    (item: InventoryItemDTO) => {
      const label = item.title ?? item.sku ?? item.id;
      void confirm({
        title: "Delete inventory item?",
        description: `Inventory item "${label}" and its stock levels will be removed.`,
        confirmLabel: "Delete",
        variant: "danger",
      }).then((confirmed) => {
        if (confirmed) {
          deleteItem(item.id);
        }
      });
    },
    [confirm, deleteItem],
  );

  const columns = useMemo<DataTableColumn<InventoryItemDTO>[]>(
    () => [
      {
        key: "sku",
        header: "Item / SKU",
        sortable: true,
        maxWidth: 220,
        text: (item) => `${item.title ?? item.sku ?? item.id}${item.sku ? ` - ${item.sku}` : ""}`,
        render: (item) => (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Boxes className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-medium text-slate-900">
                {item.title ?? item.sku ?? item.id}
              </p>
              <p className="truncate font-mono text-xs text-slate-500">{item.sku ?? "No SKU"}</p>
            </div>
          </div>
        ),
      },
      {
        key: "warehouse",
        header: "Warehouse",
        render: (item) =>
          item.levels.length === 0 ? (
            <span className="text-xs text-slate-400">No locations</span>
          ) : (
            <div className="space-y-1.5">
              {item.levels.map((lvl) => (
                <div
                  key={lvl.id}
                  className="flex h-7 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-700"
                >
                  <Warehouse className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>{locationMap.get(lvl.locationId) ?? lvl.locationId.slice(0, 8)}</span>
                </div>
              ))}
            </div>
          ),
      },
      {
        key: "levels",
        header: "Stock Levels",
        nowrap: true,
        render: (item) =>
          item.levels.length === 0 ? (
            <span className="text-xs text-slate-400">—</span>
          ) : (
            <div className="space-y-2">
              {item.levels.map((lvl) => (
                <div
                  key={lvl.id}
                  className="flex items-start gap-2 whitespace-nowrap text-xs tabular-nums"
                >
                  <div className="inline-flex flex-col items-center gap-0.5">
                    <div className="inline-flex items-center gap-1">
                      <PermissionGate permission="inventory:write">
                        <IconButton
                          variant="secondary"
                          size="xs"
                          title="Decrease by 1"
                          aria-label="Decrease stock by 1"
                          onClick={() =>
                            adjustStock({
                              itemId: item.id,
                              locationId: lvl.locationId,
                              delta: -1,
                            })
                          }
                          className="h-6 w-6 rounded-md"
                        >
                          <Minus className="h-3 w-3" />
                        </IconButton>
                      </PermissionGate>
                      <span
                        className={
                          lvl.availableQuantity > 5
                            ? "min-w-12 text-center font-semibold text-emerald-700"
                            : "min-w-12 text-center font-semibold text-amber-700"
                        }
                      >
                        {lvl.availableQuantity} / {lvl.stockedQuantity}
                      </span>
                      <PermissionGate permission="inventory:write">
                        <IconButton
                          variant="secondary"
                          size="xs"
                          title="Increase by 5"
                          aria-label="Increase stock by 5"
                          onClick={() =>
                            adjustStock({
                              itemId: item.id,
                              locationId: lvl.locationId,
                              delta: 5,
                            })
                          }
                          className="h-6 w-6 rounded-md"
                        >
                          <Plus className="h-3 w-3" />
                        </IconButton>
                      </PermissionGate>
                    </div>
                    <p className="text-center text-[10px] text-slate-400">available / stocked</p>
                  </div>
                  {(lvl.reservedQuantity > 0 || lvl.incomingQuantity > 0) && (
                    <div className="flex h-6 items-center gap-2">
                      {lvl.reservedQuantity > 0 && (
                        <span className="text-[11px] text-amber-600">
                          ({lvl.reservedQuantity} reserved)
                        </span>
                      )}
                      {lvl.incomingQuantity > 0 && (
                        <span className="text-[11px] text-indigo-600">
                          (+{lvl.incomingQuantity} incoming)
                        </span>
                      )}
                    </div>
                  )}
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
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openOverlay({ type: "level", item })}
              >
                Set Stock
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete inventory item ${item.title ?? item.sku ?? item.id}`}
                onClick={() => handleDeleteItem(item)}
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            </div>
          </PermissionGate>
        ),
      },
    ],
    [adjustStock, handleDeleteItem, locationMap, openOverlay],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Track stock levels across warehouses."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              render={<Link to={ROUTES.inventoryReservations} />}
              nativeButton={false}
              variant="secondary"
            >
              Reservations
            </Button>
            <PermissionGate permission="inventory:write">
              <Button onClick={() => overlay.open({ type: "create" })}>
                <Plus className="h-4 w-4" />
                Add Inventory Item
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <DataTable
        rows={itemsQuery.data?.inventory_items ?? []}
        columns={columns}
        rowKey={(i) => i.id}
        loading={itemsQuery.isLoading}
        error={itemsQuery.error}
        onRetry={() => void itemsQuery.refetch()}
        count={itemsQuery.data?.count}
        limit={DEFAULT_PAGE_SIZE}
        offset={list.offset}
        onPageChange={list.setOffset}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        searchableName="SKU or item title"
        filterDefinitions={filterDefinitions}
        filterValues={filterValues}
        onFilterValuesChange={list.setFilters}
        onClearAllFilters={() => list.clearFilters(INVENTORY_FILTER_KEYS)}
        emptyTitle="No inventory items"
        emptyDescription="Add an item to track warehouse stock."
      />

      <CreateInventoryItemDrawer
        open={isCreateOpen}
        onClose={overlay.close}
        existingSkus={existingSkus}
        isPending={createItemMutation.isPending}
        onSubmit={onCreateItem}
      />

      <Drawer
        open={Boolean(levelItem)}
        onClose={overlay.close}
        title="Set Warehouse Stock Level"
        description={
          levelItem ? `Item: ${levelItem.title ?? levelItem.sku ?? levelItem.id}` : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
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
