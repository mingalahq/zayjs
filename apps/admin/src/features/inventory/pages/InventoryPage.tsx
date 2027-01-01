import { zodResolver } from "@hookform/resolvers/zod";
import { IconMinus as Minus, IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { InventoryItemDTO } from "@zay/types";
import { Badge, Button, Drawer, Field, IconButton, Input, PageHeader, Select } from "@zay/ui";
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

const ALL_LOCATIONS_VALUE = "__all__";
const INVENTORY_FILTER_KEYS = ["location_id", ...CREATED_DATE_FILTER_KEYS] as const;

function summarizeInventoryLevels(
  levels: InventoryItemDTO["levels"],
  locationFilter: string,
): {
  scopedLevels: InventoryItemDTO["levels"];
  available: number;
  reserved: number;
  stocked: number;
  incoming: number;
} {
  const scopedLevels = locationFilter
    ? levels.filter((lvl) => lvl.locationId === locationFilter)
    : levels;

  let available = 0;
  let reserved = 0;
  let stocked = 0;
  let incoming = 0;

  for (const lvl of scopedLevels) {
    available += lvl.availableQuantity;
    reserved += lvl.reservedQuantity;
    stocked += lvl.stockedQuantity;
    incoming += lvl.incomingQuantity;
  }

  return { scopedLevels, available, reserved, stocked, incoming };
}

function getAvailabilityTone(available: number): string {
  if (available <= 0) {
    return "text-rose-600";
  }

  if (available <= 5) {
    return "text-amber-700";
  }

  return "text-emerald-700";
}

export function InventoryPage() {
  const list = useListParams();
  const overlay = useDisclosure<InventoryOverlay>();

  const locationFilter = list.getFilter("location_id");
  const createdPreset = list.getFilter("created_preset");
  const createdAfter = list.getFilter("created_after");
  const createdBefore = list.getFilter("created_before");

  const isCreateOpen = overlay.isOpen && overlay.data?.type === "create";
  const selectedLevelItem =
    overlay.isOpen && overlay.data?.type === "level" ? overlay.data.item : null;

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

  const levelItem = useMemo(() => {
    if (!selectedLevelItem) {
      return null;
    }

    return (
      itemsQuery.data?.inventory_items.find((item) => item.id === selectedLevelItem.id) ??
      selectedLevelItem
    );
  }, [itemsQuery.data, selectedLevelItem]);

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
        label: "Location",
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

  const drawerLocationOptions = useMemo(
    () => [{ value: ALL_LOCATIONS_VALUE, label: "All locations" }, ...locationOptions],
    [locationOptions],
  );

  const watchedLocationId = levelForm.watch("locationId");
  const isAllLocationsSelected = !watchedLocationId || watchedLocationId === ALL_LOCATIONS_VALUE;
  const selectedLocationLevel = useMemo(
    () =>
      isAllLocationsSelected
        ? null
        : (levelItem?.levels.find((lvl) => lvl.locationId === watchedLocationId) ?? null),
    [isAllLocationsSelected, levelItem, watchedLocationId],
  );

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
    levelForm.reset({
      locationId: ALL_LOCATIONS_VALUE,
      stockedQuantity: 0,
      incomingQuantity: 0,
    });
  }, [levelForm, levelItem]);

  const handleCreateItem = async (vals: CreateInventoryItemFormValues) => {
    await createItemMutation.mutateAsync({
      title: vals.title || null,
      sku: vals.sku || null,
      requiresShipping: vals.requiresShipping,
      ...(vals.variantId ? { variantId: vals.variantId } : {}),
    });
    overlay.close();
  };

  const handleSaveLevel = async (vals: StockLevelFormValues) => {
    if (!levelItem || !vals.locationId || vals.locationId === ALL_LOCATIONS_VALUE) {
      return;
    }

    await upsertLevelMutation.mutateAsync({ itemId: levelItem.id, ...vals });
    overlay.close();
  };

  const { mutate: adjustStock } = adjustMutation;
  const { mutate: deleteItem } = deleteMutation;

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
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">
              {item.title ?? item.sku ?? item.id}
            </p>
            <p className="truncate font-mono text-xs text-slate-500">{item.sku ?? "No SKU"}</p>
          </div>
        ),
      },
      {
        key: "locations",
        header: "Locations",
        nowrap: true,
        render: (item) => {
          const { scopedLevels } = summarizeInventoryLevels(item.levels, locationFilter);

          if (scopedLevels.length === 0) {
            return <span className="text-xs text-slate-400">No locations</span>;
          }

          if (scopedLevels.length === 1) {
            const locId = scopedLevels[0]!.locationId;
            return (
              <span className="text-xs font-medium text-slate-700">
                {locationMap.get(locId) ?? locId.slice(0, 8)}
              </span>
            );
          }

          return (
            <button
              type="button"
              onClick={() => overlay.open({ type: "level", item })}
              className="cursor-pointer transition-opacity hover:opacity-80"
            >
              <Badge variant="neutral">{scopedLevels.length} locations</Badge>
            </button>
          );
        },
      },
      {
        key: "available",
        header: "Available",
        align: "right",
        nowrap: true,
        render: (item) => {
          const { scopedLevels, available } = summarizeInventoryLevels(item.levels, locationFilter);

          if (scopedLevels.length === 0) {
            return <span className="text-xs text-slate-400">—</span>;
          }

          if (locationFilter && scopedLevels.length === 1) {
            const lvl = scopedLevels[0]!;
            return (
              <div className="inline-flex items-center justify-end gap-1.5 text-xs tabular-nums">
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
                  className={`min-w-8 text-center font-semibold ${getAvailabilityTone(lvl.availableQuantity)}`}
                >
                  {lvl.availableQuantity}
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
            );
          }

          return (
            <span
              className={`text-sm font-semibold tabular-nums ${getAvailabilityTone(available)}`}
            >
              {available}
            </span>
          );
        },
      },
      {
        key: "reserved",
        header: "Reserved",
        align: "right",
        nowrap: true,
        render: (item) => {
          const { scopedLevels, reserved } = summarizeInventoryLevels(item.levels, locationFilter);

          if (scopedLevels.length === 0) {
            return <span className="text-xs text-slate-400">—</span>;
          }

          return (
            <span
              className={
                reserved > 0
                  ? "text-sm font-medium text-amber-600 tabular-nums"
                  : "text-sm text-slate-400 tabular-nums"
              }
            >
              {reserved}
            </span>
          );
        },
      },
      {
        key: "stocked",
        header: "Stocked",
        align: "right",
        nowrap: true,
        render: (item) => {
          const { scopedLevels, stocked } = summarizeInventoryLevels(item.levels, locationFilter);

          if (scopedLevels.length === 0) {
            return <span className="text-xs text-slate-400">—</span>;
          }

          return <span className="text-sm font-medium text-slate-900 tabular-nums">{stocked}</span>;
        },
      },
      {
        key: "incoming",
        header: "Incoming",
        align: "right",
        nowrap: true,
        render: (item) => {
          const { scopedLevels, incoming } = summarizeInventoryLevels(item.levels, locationFilter);

          if (scopedLevels.length === 0 || incoming === 0) {
            return <span className="text-xs text-slate-400">—</span>;
          }

          return (
            <span className="text-xs font-medium text-indigo-600 tabular-nums">+{incoming}</span>
          );
        },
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
                onClick={() => overlay.open({ type: "level", item })}
              >
                Edit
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
    [adjustStock, handleDeleteItem, locationFilter, locationMap, overlay.open],
  );

  const renderAllLocationsList = () => {
    if (!levelItem || levelItem.levels.length === 0) {
      return (
        <p className="text-xs text-slate-500">
          Select a specific location above to assign stock to this item.
        </p>
      );
    }

    return (
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {levelItem.levels.map((lvl) => (
          <div
            key={lvl.id}
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
          >
            <button
              type="button"
              onClick={() => {
                levelForm.setValue("locationId", lvl.locationId);
                levelForm.setValue("stockedQuantity", lvl.stockedQuantity);
                levelForm.setValue("incomingQuantity", lvl.incomingQuantity);
              }}
              className="min-w-0 flex-1 cursor-pointer text-left transition-opacity hover:opacity-75"
            >
              <p className="truncate font-medium text-slate-900">
                {locationMap.get(lvl.locationId) ?? lvl.locationId.slice(0, 8)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {lvl.reservedQuantity > 0 ? `${lvl.reservedQuantity} reserved · ` : ""}
                {lvl.incomingQuantity > 0 ? `+${lvl.incomingQuantity} incoming` : "No incoming"}
              </p>
            </button>
            <div className="inline-flex items-center gap-1.5 tabular-nums">
              <PermissionGate permission="inventory:write">
                <IconButton
                  variant="secondary"
                  size="xs"
                  title="Decrease by 1"
                  aria-label="Decrease stock by 1"
                  onClick={() =>
                    adjustStock({
                      itemId: levelItem.id,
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
                className={`min-w-12 text-center font-semibold ${getAvailabilityTone(lvl.availableQuantity)}`}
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
                      itemId: levelItem.id,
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
          </div>
        ))}
      </div>
    );
  };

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
                Create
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
        onSubmit={handleCreateItem}
      />

      <Drawer
        open={Boolean(levelItem)}
        onClose={overlay.close}
        title="Edit Stock Level"
        description={
          levelItem ? `Item: ${levelItem.title ?? levelItem.sku ?? levelItem.id}` : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              {isAllLocationsSelected ? "Close" : "Cancel"}
            </Button>
            {!isAllLocationsSelected && (
              <Button
                type="submit"
                form="stock-level-form"
                disabled={upsertLevelMutation.isPending}
              >
                {upsertLevelMutation.isPending ? "Saving..." : "Save"}
              </Button>
            )}
          </>
        }
      >
        <form
          id="stock-level-form"
          onSubmit={levelForm.handleSubmit(handleSaveLevel)}
          className="space-y-4"
          noValidate
        >
          <Field label="Location" required error={levelForm.formState.errors.locationId?.message}>
            <Controller
              control={levelForm.control}
              name="locationId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(nextLocationId) => {
                    field.onChange(nextLocationId);

                    if (nextLocationId === ALL_LOCATIONS_VALUE) {
                      levelForm.setValue("stockedQuantity", 0);
                      levelForm.setValue("incomingQuantity", 0);
                      return;
                    }

                    const existingLevel = levelItem?.levels.find(
                      (lvl) => lvl.locationId === nextLocationId,
                    );
                    levelForm.setValue("stockedQuantity", existingLevel?.stockedQuantity ?? 0);
                    levelForm.setValue("incomingQuantity", existingLevel?.incomingQuantity ?? 0);
                  }}
                  options={drawerLocationOptions}
                  placeholder="Select location..."
                />
              )}
            />
          </Field>

          {isAllLocationsSelected ? (
            renderAllLocationsList()
          ) : (
            <>
              {levelItem && selectedLocationLevel && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs tabular-nums">
                  <div className="space-y-0.5">
                    <p className="font-medium text-slate-700">
                      Available:{" "}
                      <span
                        className={`font-semibold ${getAvailabilityTone(selectedLocationLevel.availableQuantity)}`}
                      >
                        {selectedLocationLevel.availableQuantity}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Reserved: {selectedLocationLevel.reservedQuantity}
                    </p>
                  </div>
                  <PermissionGate permission="inventory:write">
                    <div className="inline-flex items-center gap-1.5">
                      <IconButton
                        variant="secondary"
                        size="xs"
                        title="Decrease by 1"
                        aria-label="Decrease stock by 1"
                        onClick={() => {
                          const nextStocked = Math.max(
                            0,
                            selectedLocationLevel.stockedQuantity - 1,
                          );
                          levelForm.setValue("stockedQuantity", nextStocked);
                          adjustStock({
                            itemId: levelItem.id,
                            locationId: selectedLocationLevel.locationId,
                            delta: -1,
                          });
                        }}
                        className="h-7 w-7 rounded-md"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton
                        variant="secondary"
                        size="xs"
                        title="Increase by 5"
                        aria-label="Increase stock by 5"
                        onClick={() => {
                          levelForm.setValue(
                            "stockedQuantity",
                            selectedLocationLevel.stockedQuantity + 5,
                          );
                          adjustStock({
                            itemId: levelItem.id,
                            locationId: selectedLocationLevel.locationId,
                            delta: 5,
                          });
                        }}
                        className="h-7 w-7 rounded-md"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </IconButton>
                    </div>
                  </PermissionGate>
                </div>
              )}

              <Field
                label="Stocked Quantity"
                hint="Physical units currently at this location."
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
            </>
          )}
        </form>
      </Drawer>
    </div>
  );
}
