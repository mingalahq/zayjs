import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconPercentage as Percent,
  IconPlus as Plus,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import { PermissionGate, useCanPermission } from "@/shared/rbac";
import type { TaxRegionDTO } from "@zay/types";
import { Button, PageHeader } from "@zay/ui";
import { DEFAULT_COUNTRY_CODE } from "@zay/utils";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { TaxDrawers } from "../components/TaxDrawers";
import { useTaxMutations, useTaxRegions } from "../hooks/useOperations";
import {
  type TaxRateFormValues,
  type TaxRegionFormValues,
  taxRateFormSchema,
  taxRegionFormSchema,
} from "../schemas/settings-schema";

type TaxOverlay = { type: "create-region" } | { type: "manage-rates"; region: TaxRegionDTO };

export function TaxSettingsPage() {
  const confirm = useConfirm();
  const canManage = useCanPermission("settings:manage");
  const overlay = useDisclosure<TaxOverlay>();
  const list = useListParams();

  const activeOverlay = overlay.data;
  const regionDrawerOpen = activeOverlay?.type === "create-region";
  const ratesTarget = activeOverlay?.type === "manage-rates" ? activeOverlay.region : null;

  const query = useTaxRegions({
    q: list.debouncedSearch || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const { createRegionMutation, deleteRegionMutation, createRateMutation, deleteRateMutation } =
    useTaxMutations();

  const regionForm = useForm<TaxRegionFormValues>({
    resolver: zodResolver(taxRegionFormSchema),
    defaultValues: {
      countryCode: DEFAULT_COUNTRY_CODE,
      provinceCode: "",
      defaultRate: 5,
      isTaxInclusive: false,
    },
  });

  const rateForm = useForm<TaxRateFormValues>({
    resolver: zodResolver(taxRateFormSchema),
    defaultValues: {
      name: "",
      code: "",
      rate: 0,
      isDefault: false,
      ruleReference: "none",
      ruleReferenceId: "",
    },
  });

  const openCreateRegionDrawer = () => {
    regionForm.reset({
      countryCode: DEFAULT_COUNTRY_CODE,
      provinceCode: "",
      defaultRate: 5,
      isTaxInclusive: false,
    });
    overlay.open({ type: "create-region" });
  };

  const activeRegion = ratesTarget
    ? (query.data?.tax_regions.find((r) => r.id === ratesTarget.id) ?? ratesTarget)
    : null;

  const handleCreateRegion = async (vals: TaxRegionFormValues) => {
    await createRegionMutation.mutateAsync({
      countryCode: vals.countryCode.toLowerCase(),
      provinceCode: vals.provinceCode?.trim() || null,
      defaultRate: vals.defaultRate,
      isTaxInclusive: vals.isTaxInclusive,
    });
    overlay.close();
  };

  const handleCreateRate = async (vals: TaxRateFormValues) => {
    if (!activeRegion) {
      return;
    }

    const rules =
      vals.ruleReference !== "none" && vals.ruleReferenceId?.trim()
        ? [
            {
              reference: vals.ruleReference,
              referenceId: vals.ruleReferenceId.trim(),
            },
          ]
        : [];
    await createRateMutation.mutateAsync({
      regionId: activeRegion.id,
      payload: {
        name: vals.name,
        code: vals.code || null,
        rate: vals.rate,
        isDefault: vals.isDefault,
        rules,
      },
    });
    rateForm.reset({
      name: "",
      code: "",
      rate: 0,
      isDefault: false,
      ruleReference: "none",
      ruleReferenceId: "",
    });
  };

  const { mutateAsync: deleteRegionAsync, isPending: isDeletingRegion } = deleteRegionMutation;

  const columns = useMemo<DataTableColumn<TaxRegionDTO>[]>(
    () => [
      {
        key: "countryCode",
        header: "Tax Region",
        sortable: true,
        maxWidth: 220,
        text: (r) =>
          r.provinceCode
            ? `${r.countryCode.toUpperCase()} - ${r.provinceCode}`
            : r.countryCode.toUpperCase(),
        render: (r) => (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold uppercase text-slate-700">
              {r.countryCode}
            </div>
            <div>
              <p className="font-medium uppercase text-slate-900">
                {r.countryCode}
                {r.provinceCode ? ` · ${r.provinceCode}` : ""}
              </p>
              <p className="font-mono text-xs text-slate-400">{r.id}</p>
            </div>
          </div>
        ),
      },
      {
        key: "defaultRate",
        header: "Default Rate",
        sortable: true,
        render: (r) => (
          <span className="text-xs font-medium tabular-nums text-slate-700">{r.defaultRate}%</span>
        ),
      },
      {
        key: "inclusive",
        header: "Pricing Mode",
        render: (r) => (
          <span className="text-xs text-slate-600">
            {r.isTaxInclusive ? "Tax Inclusive" : "Tax Exclusive"}
          </span>
        ),
      },
      {
        key: "rates",
        header: "Override Rates",
        render: (r) => <span className="text-xs text-slate-600">{r.rates.length} rate(s)</span>,
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (r) => (
          <RowActionsMenu
            ariaLabel={`Actions for tax region ${r.countryCode.toUpperCase()}`}
            groups={[
              [
                {
                  label: "Manage Rates",
                  icon: <Percent className="h-3.5 w-3.5" />,
                  onSelect: () => overlay.open({ type: "manage-rates", region: r }),
                },
              ],
              ...(canManage
                ? [
                    [
                      {
                        disabled: isDeletingRegion,
                        destructive: true,
                        label: "Delete",
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        onSelect: () => {
                          void confirm({
                            title: "Delete Tax Region",
                            description: `Delete tax region "${r.countryCode.toUpperCase()}${r.provinceCode ? ` · ${r.provinceCode}` : ""}" and all its override rates?`,
                            confirmLabel: "Delete",
                            onConfirm: async () => {
                              await deleteRegionAsync(r.id);
                            },
                          });
                        },
                      },
                    ],
                  ]
                : []),
            ]}
          />
        ),
      },
    ],
    [canManage, confirm, deleteRegionAsync, isDeletingRegion, overlay.open],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tax Regions"
        description="Configure country tax rates and product override rules."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={openCreateRegionDrawer}>
              <Plus className="h-4 w-4" />
              Create
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={query.data?.tax_regions ?? []}
        columns={columns}
        rowKey={(r) => r.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="tax region"
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No tax regions configured"
        emptyDescription="Add a country tax region for checkout."
      />

      <TaxDrawers
        regionDrawerOpen={regionDrawerOpen}
        activeRegion={activeRegion}
        regionForm={regionForm}
        rateForm={rateForm}
        isCreatingRegion={createRegionMutation.isPending}
        isCreatingRate={createRateMutation.isPending}
        isDeletingRate={deleteRateMutation.isPending}
        onClose={overlay.close}
        onCreateRegion={handleCreateRegion}
        onCreateRate={handleCreateRate}
        onRequestDeleteRate={(region, rate) => {
          void confirm({
            title: "Delete Tax Rate",
            description: `Delete override tax rate "${rate.name}" (${rate.rate}%)?`,
            confirmLabel: "Delete",
            onConfirm: async () => {
              await deleteRateMutation.mutateAsync({
                regionId: region.id,
                rateId: rate.id,
              });
            },
          });
        }}
      />
    </div>
  );
}
