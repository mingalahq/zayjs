import { zodResolver } from "@hookform/resolvers/zod";
import { IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import type { ReservationItemDTO } from "@zay/types";
import {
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
import { useCallback, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useStoreSettings } from "@/features/settings/hooks/useStoreSettings";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";
import {
  useInventoryItems,
  useInventoryLocations,
  useReservationMutations,
  useReservationsList,
} from "../hooks/useInventory";
import { type ReservationFormValues, reservationFormSchema } from "../schemas/inventory-schema";

export function ReservationsPage() {
  const confirm = useConfirm();
  const list = useListParams();
  const createDrawer = useDisclosure();

  const [itemSearch, setItemSearch] = useState("");
  const debouncedItemSearch = useDebouncedValue(itemSearch.trim(), 250);
  const [selectedItemOption, setSelectedItemOption] = useState<ComboboxOption | null>(null);

  const resQuery = useReservationsList({
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const itemsQuery = useInventoryItems();
  const pickerItemsQuery = useInventoryItems(
    { q: debouncedItemSearch || undefined, limit: DEFAULT_PAGE_SIZE },
    createDrawer.isOpen,
  );
  const locationsQuery = useInventoryLocations();
  const { data: storeData } = useStoreSettings({ enabled: createDrawer.isOpen });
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

  const defaultLocationId = useMemo(() => {
    const configuredId = storeData?.store.defaultLocationId ?? null;

    if (configuredId && locations.some((loc) => loc.id === configuredId)) {
      return configuredId;
    }

    return configuredId ?? locations[0]?.id ?? "";
  }, [locations, storeData?.store.defaultLocationId]);

  const openCreateDrawer = () => {
    setItemSearch("");
    setSelectedItemOption(null);
    form.reset({
      inventoryItemId: "",
      locationId: defaultLocationId,
      quantity: 1,
      description: "",
      allowBackorder: false,
    });
    createDrawer.open();
  };

  const handleCreate = async (vals: ReservationFormValues) => {
    await createMutation.mutateAsync({
      ...vals,
      description: vals.description || null,
    });
    createDrawer.close();
  };

  const { mutateAsync: releaseReservationAsync, isPending: isReleasing } = releaseMutation;

  const handleRelease = useCallback(
    (reservation: ReservationItemDTO) => {
      const item = itemMap.get(reservation.inventoryItemId);
      const itemLabel = item?.title ?? item?.sku ?? reservation.inventoryItemId;

      void confirm({
        title: "Release reservation?",
        description: `Release ${reservation.quantity} reserved unit(s) of ${itemLabel} back to available stock.`,
        confirmLabel: "Release",
        variant: "danger",
        onConfirm: async () => {
          await releaseReservationAsync(reservation.id);
        },
      });
    },
    [confirm, itemMap, releaseReservationAsync],
  );

  const columns = useMemo<DataTableColumn<ReservationItemDTO>[]>(
    () => [
      {
        key: "item",
        header: "Inventory Item",
        sortable: true,
        maxWidth: 220,
        text: (r) => {
          const item = itemMap.get(r.inventoryItemId);
          return r.description
            ? `${item?.title ?? item?.sku ?? r.inventoryItemId} - ${r.description}`
            : (item?.title ?? item?.sku ?? r.inventoryItemId);
        },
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
        sortable: true,
        maxWidth: 180,
        text: (r) => locMap.get(r.locationId) ?? r.locationId,
        render: (r) => (
          <span className="text-slate-700">{locMap.get(r.locationId) ?? r.locationId}</span>
        ),
      },
      {
        key: "quantity",
        header: "Reserved Qty",
        align: "right",
        sortable: true,
        render: (r) => (
          <span className="text-xs font-medium tabular-nums text-slate-700">
            {r.quantity} units
          </span>
        ),
      },
      {
        key: "createdAt",
        header: "Created",
        nowrap: true,
        sortable: true,
        render: (r) => (
          <span className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</span>
        ),
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (r) => (
          <PermissionGate permission="inventory:write">
            <RowActionsMenu
              ariaLabel={`Actions for reservation ${r.id}`}
              groups={[
                [
                  {
                    disabled: isReleasing,
                    destructive: true,
                    label: "Release",
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    onSelect: () => handleRelease(r),
                  },
                ],
              ]}
            />
          </PermissionGate>
        ),
      },
    ],
    [handleRelease, isReleasing, itemMap, locMap],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reservations"
        description="View and manage reserved stock."
        actions={
          <PermissionGate permission="inventory:write">
            <Button onClick={openCreateDrawer}>
              <Plus className="h-4 w-4" />
              Create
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
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="reservation or inventory item"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No active reservations"
        emptyDescription="Reserved stock for active orders appears here."
      />

      <Drawer
        open={createDrawer.isOpen}
        onClose={createDrawer.close}
        title="Create Stock Reservation"
        footer={
          <>
            <Button variant="secondary" onClick={createDrawer.close}>
              Cancel
            </Button>
            <Button type="submit" form="reservation-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="reservation-form"
          onSubmit={form.handleSubmit(handleCreate)}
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
