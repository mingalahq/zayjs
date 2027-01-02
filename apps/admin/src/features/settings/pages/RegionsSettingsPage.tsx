import { zodResolver } from "@hookform/resolvers/zod";
import { IconPencil as Pencil, IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import type { RegionDTO } from "@zay/types";
import { Button, Checkbox, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { DEFAULT_COUNTRY_CODE, DEFAULT_CURRENCY_CODE, getCountryPreset } from "@zay/utils";
import { useCallback, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { CountryChipSelect, CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { useRegionMutations, useRegionsList } from "../hooks/useSettings";
import { type RegionFormValues, regionFormSchema } from "../schemas/settings-schema";

type RegionOverlay = { type: "create" } | { type: "edit"; region: RegionDTO };

function buildRegionCountries(iso2Codes: string[]) {
  return iso2Codes
    .map((raw) => raw.trim().toLowerCase().slice(0, 2))
    .filter((iso2) => iso2.length === 2)
    .map((iso2) => {
      const preset = getCountryPreset(iso2);
      const name = preset?.name ?? iso2.toUpperCase();

      return { iso2, iso3: preset?.iso3, name, displayName: name };
    });
}

export function RegionsSettingsPage() {
  const confirm = useConfirm();
  const overlay = useDisclosure<RegionOverlay>();
  const list = useListParams();

  const activeOverlay = overlay.data;
  const drawerOpen = overlay.isOpen;
  const editing = activeOverlay?.type === "edit" ? activeOverlay.region : null;

  const { data, isLoading, error, refetch } = useRegionsList(undefined, {
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const { saveMutation, deleteMutation } = useRegionMutations();

  const form = useForm<RegionFormValues>({
    resolver: zodResolver(regionFormSchema),
    defaultValues: {
      name: "",
      currencyCode: DEFAULT_CURRENCY_CODE,
      countryCodes: [DEFAULT_COUNTRY_CODE],
      taxInclusive: false,
      automaticTaxes: true,
    },
  });

  const openRegionDrawer = useCallback(
    (region?: RegionDTO) => {
      form.reset({
        name: region?.name ?? "",
        currencyCode: region?.currencyCode ?? DEFAULT_CURRENCY_CODE,
        countryCodes: region
          ? region.countries.map((c) => c.iso2.toLowerCase())
          : [DEFAULT_COUNTRY_CODE],
        taxInclusive: region?.taxInclusive ?? false,
        automaticTaxes: region?.automaticTaxes ?? true,
      });
      overlay.open(region ? { type: "edit", region } : { type: "create" });
    },
    [form, overlay.open],
  );

  const handleSubmit = async (vals: RegionFormValues) => {
    await saveMutation.mutateAsync({
      id: editing?.id,
      payload: {
        name: vals.name,
        currencyCode: vals.currencyCode.toLowerCase(),
        taxInclusive: vals.taxInclusive,
        automaticTaxes: vals.automaticTaxes,
        countries: buildRegionCountries(vals.countryCodes),
      },
    });
    overlay.close();
  };

  const { mutateAsync: deleteRegionAsync, isPending: isDeletingRegion } = deleteMutation;

  const columns = useMemo<DataTableColumn<RegionDTO>[]>(
    () => [
      {
        key: "name",
        header: "Region",
        sortable: true,
        maxWidth: 220,
        text: (r) => r.name,
        render: (r) => (
          <div>
            <p className="font-medium text-slate-900">{r.name}</p>
            <p className="text-xs text-slate-500">
              {r.countries.map((c) => c.displayName).join(", ") || "No countries"}
            </p>
          </div>
        ),
      },
      {
        key: "currencyCode",
        header: "Currency",
        sortable: true,
        render: (r) => (
          <span className="text-xs font-medium text-slate-700">{r.currencyCode.toUpperCase()}</span>
        ),
      },
      {
        key: "tax",
        header: "Tax Rules",
        render: (r) => (
          <span className="text-xs text-slate-600">
            {r.taxInclusive ? "Tax Inclusive" : "Tax Exclusive"}
            {r.automaticTaxes ? " · Auto Tax" : ""}
          </span>
        ),
      },
      {
        key: "providers",
        header: "Providers",
        render: (r) => (
          <span className="text-xs text-slate-500">
            {r.paymentProviderIds.join(", ")} · {r.fulfillmentProviderIds.join(", ")}
          </span>
        ),
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (r) => (
          <PermissionGate permission="settings:manage">
            <RowActionsMenu
              ariaLabel={`Actions for region ${r.name}`}
              groups={[
                [
                  {
                    label: "Edit",
                    icon: <Pencil className="h-3.5 w-3.5" />,
                    onSelect: () => openRegionDrawer(r),
                  },
                ],
                [
                  {
                    disabled: isDeletingRegion,
                    destructive: true,
                    label: "Delete",
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    onSelect: () => {
                      void confirm({
                        title: "Delete Region",
                        description: `Delete region "${r.name}"? Checkout sessions using this region may be affected.`,
                        confirmLabel: "Delete",
                        onConfirm: async () => {
                          await deleteRegionAsync(r.id);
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
    [confirm, deleteRegionAsync, isDeletingRegion, openRegionDrawer],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Regions"
        description="Manage currencies, tax rules, and countries."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => openRegionDrawer()}>
              <Plus className="h-4 w-4" />
              Create
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={data?.regions ?? []}
        columns={columns}
        rowKey={(r) => r.id}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="region"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No regions configured"
        emptyDescription="Add a region to configure store currencies."
      />

      <Drawer
        open={drawerOpen}
        onClose={overlay.close}
        title={editing ? "Edit Region" : "Create Region"}
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="region-form" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="region-form"
          onSubmit={form.handleSubmit(handleSubmit)}
          className="space-y-4"
          noValidate
        >
          <Field label="Region Name" required error={form.formState.errors.name?.message}>
            <Input {...form.register("name")} placeholder="e.g. Southeast Asia" />
          </Field>
          <Field label="Currency" required error={form.formState.errors.currencyCode?.message}>
            <Controller
              control={form.control}
              name="currencyCode"
              render={({ field }) => (
                <CurrencyCombobox
                  scope="all"
                  value={field.value}
                  onChange={field.onChange}
                  invalid={Boolean(form.formState.errors.currencyCode)}
                  ariaLabel="Region Currency"
                />
              )}
            />
          </Field>
          <Field label="Countries">
            <Controller
              control={form.control}
              name="countryCodes"
              render={({ field }) => (
                <CountryChipSelect
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="Add country..."
                />
              )}
            />
          </Field>
          <div className="space-y-2.5 pt-1">
            <Controller
              control={form.control}
              name="taxInclusive"
              render={({ field }) => (
                <Checkbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  label="Prices are tax-inclusive"
                />
              )}
            />
            <Controller
              control={form.control}
              name="automaticTaxes"
              render={({ field }) => (
                <Checkbox
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  label="Calculate taxes automatically at checkout"
                />
              )}
            />
          </div>
        </form>
      </Drawer>
    </div>
  );
}
