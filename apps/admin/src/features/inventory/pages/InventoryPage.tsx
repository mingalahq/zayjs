import {
  IconMinus as Minus,
  IconPencil as Pencil,
  IconPlus as Plus,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import type { InventoryItemDTO } from "@zay/types";
import { Button, IconButton, PageHeader } from "@zay/ui";
import { useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import { CREATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { PermissionGate } from "@/shared/rbac";
import { CreateInventoryItemDrawer } from "../components/CreateInventoryItemDrawer";
import { EditStockLevelDrawer } from "../components/EditStockLevelDrawer";
import {
  useInventoryItems,
  useInventoryLocations,
  useInventoryMutations,
} from "../hooks/useInventory";
import {
  buildCreateInventoryPayload,
  getAvailabilityTone,
  summarizeInventoryLevels,
} from "../lib/inventory-utils";
import type { CreateInventoryItemFormValues } from "../schemas/inventory-schema";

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

  const openLevelDrawer = useCallback(
    (item: InventoryItemDTO) => {
      overlay.open({ type: "level", item });
    },
    [overlay.open],
  );

  const handleCreateItem = async (values: CreateInventoryItemFormValues) => {
    await createItemMutation.mutateAsync(buildCreateInventoryPayload(values));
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
              onClick={() => openLevelDrawer(item)}
              className="cursor-pointer text-xs font-medium text-slate-700 underline-offset-2 hover:underline"
            >
              {scopedLevels.length} locations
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
            <RowActionsMenu
              ariaLabel={`Actions for inventory item ${item.title ?? item.sku ?? item.id}`}
              groups={[
                [
                  {
                    label: "Edit",
                    icon: <Pencil className="h-3.5 w-3.5" />,
                    onSelect: () => openLevelDrawer(item),
                  },
                ],
                [
                  {
                    destructive: true,
                    label: "Delete",
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    onSelect: () => handleDeleteItem(item),
                  },
                ],
              ]}
            />
          </PermissionGate>
        ),
      },
    ],
    [adjustStock, handleDeleteItem, locationFilter, locationMap, openLevelDrawer],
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

      <EditStockLevelDrawer
        isSaving={upsertLevelMutation.isPending}
        item={levelItem}
        locationMap={locationMap}
        locationOptions={locationOptions}
        onClose={overlay.close}
        onAdjustStock={adjustStock}
        onSaveLevel={async (payload) => {
          await upsertLevelMutation.mutateAsync(payload);
        }}
      />
    </div>
  );
}
