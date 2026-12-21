import { zodResolver } from "@hookform/resolvers/zod";
import { IconGlobe as Globe, IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { RegionDTO } from "@zay/types";
import { Badge, Button, Checkbox, Drawer, Field, Input, PageHeader } from "@zay/ui";
import { DEFAULT_COUNTRY_CODE, DEFAULT_CURRENCY_CODE, getCountryPreset } from "@zay/utils";
import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { CountryChipSelect, CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { useRegionMutations, useRegionsList } from "../hooks/useSettings";
import { type RegionFormValues, regionFormSchema } from "../schemas/settings.schema";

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

function getRegionSubmitLabel(isPending: boolean, isEditing: boolean): string {
  if (isPending) {
    return "Saving...";
  }

  return isEditing ? "Save Region" : "Create Region";
}

type RegionOverlay = { type: "create" } | { type: "edit"; region: RegionDTO };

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

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }

    form.reset({
      name: editing?.name ?? "",
      currencyCode: editing?.currencyCode ?? DEFAULT_CURRENCY_CODE,
      countryCodes: editing
        ? editing.countries.map((c) => c.iso2.toLowerCase())
        : [DEFAULT_COUNTRY_CODE],
      taxInclusive: editing?.taxInclusive ?? false,
      automaticTaxes: editing?.automaticTaxes ?? true,
    });
  }, [drawerOpen, editing, form]);

  async function onSubmit(vals: RegionFormValues) {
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
  }

  const openOverlay = overlay.open;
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
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Globe className="h-4 w-4" />
            </div>
            <div>
              <p className="font-medium text-slate-900">{r.name}</p>
              <p className="text-xs text-slate-500">
                {r.countries.map((c) => c.displayName).join(", ") || "No countries"}
              </p>
            </div>
          </div>
        ),
      },
      {
        key: "currencyCode",
        header: "Currency",
        sortable: true,
        render: (r) => <Badge variant="accent">{r.currencyCode.toUpperCase()}</Badge>,
      },
      {
        key: "tax",
        header: "Tax Rules",
        render: (r) => (
          <div className="flex gap-1.5">
            <Badge variant={r.taxInclusive ? "success" : "neutral"}>
              {r.taxInclusive ? "Tax Inclusive" : "Tax Exclusive"}
            </Badge>
            {r.automaticTaxes && <Badge variant="neutral">Auto Tax</Badge>}
          </div>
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
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openOverlay({ type: "edit", region: r })}
              >
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete region ${r.name}`}
                disabled={isDeletingRegion}
                onClick={() => {
                  void confirm({
                    title: "Delete Region",
                    description: `Delete region "${r.name}"? Checkout sessions using this region may be affected.`,
                    confirmLabel: "Delete Region",
                    onConfirm: async () => {
                      await deleteRegionAsync(r.id);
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
    [confirm, deleteRegionAsync, isDeletingRegion, openOverlay],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Regions"
        description="Manage currencies, tax rules, and countries."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => overlay.open({ type: "create" })}>
              <Plus className="h-4 w-4" />
              Create Region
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
              {getRegionSubmitLabel(saveMutation.isPending, Boolean(editing))}
            </Button>
          </>
        }
      >
        <form
          id="region-form"
          onSubmit={form.handleSubmit(onSubmit)}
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
