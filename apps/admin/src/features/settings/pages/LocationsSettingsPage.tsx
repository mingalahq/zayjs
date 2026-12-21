import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconLink as Link2,
  IconMapPin as MapPin,
  IconPlus as Plus,
  IconTrash as Trash2,
  IconUnlink as Unlink,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { StockLocationDTO } from "@zay/types";
import {
  Badge,
  Button,
  Combobox,
  Drawer,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
} from "@zay/ui";
import { COUNTRY_OPTIONS } from "@zay/utils";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import {
  useSalesChannelsList,
  useStockLocationMutations,
  useStockLocationsList,
} from "../hooks/useSettings";
import { type StockLocationFormValues, stockLocationFormSchema } from "../schemas/settings.schema";

type StockLocationWithChannels = StockLocationDTO & { salesChannelIds?: string[] };
type LocationOverlay = { type: "create" } | { type: "link-channels"; locationId: string };

export function LocationsSettingsPage() {
  const confirm = useConfirm();
  const overlay = useDisclosure<LocationOverlay>();
  const list = useListParams();
  const [selectedChannelId, setSelectedChannelId] = useState("");

  const activeOverlay = overlay.data;
  const isCreateOpen = activeOverlay?.type === "create";
  const linkLocationId = activeOverlay?.type === "link-channels" ? activeOverlay.locationId : null;

  const locationsQuery = useStockLocationsList({
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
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
    if (isCreateOpen) {
      form.reset({ name: "", address1: "", city: "", countryCode: "us" });
    }
  }, [isCreateOpen, form]);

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
    overlay.close();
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

  const openOverlay = overlay.open;
  const { mutateAsync: deleteLocationAsync, isPending: isDeletingLocation } = deleteMutation;

  const columns = useMemo<DataTableColumn<StockLocationWithChannels>[]>(
    () => [
      {
        key: "name",
        header: "Warehouse / Location",
        sortable: true,
        maxWidth: 220,
        text: (loc) =>
          loc.address
            ? `${loc.name} - ${loc.address.address1}, ${loc.address.city} (${loc.address.countryCode.toUpperCase()})`
            : loc.name,
        render: (loc) => (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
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
                  setSelectedChannelId("");
                  openOverlay({ type: "link-channels", locationId: loc.id });
                }}
              >
                <Link2 className="h-3.5 w-3.5" />
                Manage Channels
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete stock location ${loc.name}`}
                disabled={isDeletingLocation}
                onClick={() => {
                  void confirm({
                    title: "Delete Stock Location",
                    description: `Delete "${loc.name}"? Inventory levels linked to this location may be affected.`,
                    confirmLabel: "Delete Location",
                    onConfirm: async () => {
                      await deleteLocationAsync(loc.id);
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
    [channelById, confirm, deleteLocationAsync, isDeletingLocation, openOverlay],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock Locations"
        description="Manage warehouses and fulfillment locations."
        actions={
          <PermissionGate permission="inventory:write">
            <Button onClick={() => overlay.open({ type: "create" })}>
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
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="stock location"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No stock locations"
        emptyDescription="Add a warehouse location to track inventory."
      />

      <Drawer
        open={isCreateOpen}
        onClose={overlay.close}
        title="Add Stock Location"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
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
            <Field label="Country">
              <Controller
                control={form.control}
                name="countryCode"
                render={({ field }) => (
                  <Select
                    value={(field.value ?? "").toLowerCase()}
                    onValueChange={field.onChange}
                    options={[...COUNTRY_OPTIONS]}
                    placeholder="Select country"
                  />
                )}
              />
            </Field>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(linkLocation)}
        onClose={overlay.close}
        title="Manage Sales Channels"
        description={linkLocation ? `Warehouse: ${linkLocation.name}` : undefined}
        footer={
          <Button variant="secondary" onClick={overlay.close}>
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
