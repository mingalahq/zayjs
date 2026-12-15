import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import type { TaxRegionDTO } from "@zay/types";
import { Badge, Button, Checkbox, Drawer, Field, Input, PageHeader, Select } from "@zay/ui";
import { Percent, Plus, Trash2 } from "lucide-react";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useTaxMutations, useTaxRegions } from "../hooks/useOperations";
import {
  type TaxRateFormValues,
  type TaxRegionFormValues,
  taxRateFormSchema,
  taxRegionFormSchema,
} from "../schemas/settings.schema";

type TaxOverlay = { type: "create-region" } | { type: "manage-rates"; region: TaxRegionDTO };

export function TaxSettingsPage() {
  const confirm = useConfirm();
  const overlay = useDisclosure<TaxOverlay>();

  const activeOverlay = overlay.data;
  const regionDrawerOpen = activeOverlay?.type === "create-region";
  const ratesTarget = activeOverlay?.type === "manage-rates" ? activeOverlay.region : null;

  const query = useTaxRegions();
  const { createRegionMutation, deleteRegionMutation, createRateMutation, deleteRateMutation } =
    useTaxMutations();

  const regionForm = useForm<TaxRegionFormValues>({
    resolver: zodResolver(taxRegionFormSchema),
    defaultValues: {
      countryCode: "US",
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

  useEffect(() => {
    if (regionDrawerOpen) {
      regionForm.reset({
        countryCode: "US",
        provinceCode: "",
        defaultRate: 5,
        isTaxInclusive: false,
      });
    }
  }, [regionDrawerOpen, regionForm]);

  const activeRegion = ratesTarget
    ? (query.data?.tax_regions.find((r) => r.id === ratesTarget.id) ?? ratesTarget)
    : null;

  async function onCreateRegion(vals: TaxRegionFormValues) {
    await createRegionMutation.mutateAsync({
      countryCode: vals.countryCode.toLowerCase(),
      provinceCode: vals.provinceCode?.trim() || null,
      defaultRate: vals.defaultRate,
      isTaxInclusive: vals.isTaxInclusive,
    });
    overlay.close();
  }

  async function onCreateRate(vals: TaxRateFormValues) {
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
  }

  const columns: DataTableColumn<TaxRegionDTO>[] = [
    {
      key: "country",
      header: "Tax Region",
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
      render: (r) => <Badge variant="accent">{r.defaultRate}%</Badge>,
    },
    {
      key: "inclusive",
      header: "Pricing Mode",
      render: (r) => (
        <Badge variant="neutral">{r.isTaxInclusive ? "Tax Inclusive" : "Tax Exclusive"}</Badge>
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
        <div className="flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => overlay.open({ type: "manage-rates", region: r })}
          >
            <Percent className="h-3.5 w-3.5" />
            Rates
          </Button>
          <PermissionGate permission="settings:manage">
            <Button
              size="sm"
              variant="danger"
              disabled={deleteRegionMutation.isPending}
              onClick={() => {
                void confirm({
                  title: "Delete Tax Region",
                  description: `Delete tax region "${r.countryCode.toUpperCase()}${r.provinceCode ? ` · ${r.provinceCode}` : ""}" and all its override rates?`,
                  confirmLabel: "Delete Tax Region",
                  onConfirm: async () => {
                    await deleteRegionMutation.mutateAsync(r.id);
                  },
                });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </PermissionGate>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tax Regions"
        description="Configure country tax rates and product override rules."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => overlay.open({ type: "create-region" })}>
              <Plus className="h-4 w-4" />
              Add Tax Region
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
        emptyTitle="No tax regions configured"
        emptyDescription="Add a country tax region for checkout."
      />

      <Drawer
        open={regionDrawerOpen}
        onClose={overlay.close}
        title="Create Tax Region"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="tax-region-form" disabled={createRegionMutation.isPending}>
              {createRegionMutation.isPending ? "Creating..." : "Create Region"}
            </Button>
          </>
        }
      >
        <form
          id="tax-region-form"
          onSubmit={regionForm.handleSubmit(onCreateRegion)}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Country (ISO2)"
              required
              error={regionForm.formState.errors.countryCode?.message}
            >
              <Input
                maxLength={2}
                {...regionForm.register("countryCode")}
                className="uppercase"
                placeholder="MM"
              />
            </Field>
            <Field label="Province / State" hint="Optional">
              <Input {...regionForm.register("provinceCode")} placeholder="CA" />
            </Field>
          </div>

          <Field
            label="Default Tax Rate (%)"
            required
            error={regionForm.formState.errors.defaultRate?.message}
          >
            <Input type="number" step="0.01" {...regionForm.register("defaultRate")} />
          </Field>

          <Controller
            control={regionForm.control}
            name="isTaxInclusive"
            render={({ field }) => (
              <Checkbox
                label="Prices include tax"
                description="Calculate tax inclusively from product prices"
                checked={field.value}
                onCheckedChange={(v) => field.onChange(Boolean(v))}
              />
            )}
          />
        </form>
      </Drawer>

      <Drawer
        open={Boolean(activeRegion)}
        onClose={overlay.close}
        title={`Tax Rates · ${activeRegion?.countryCode.toUpperCase() ?? ""}`}
        description={`Default rate: ${activeRegion?.defaultRate ?? 0}%`}
      >
        {activeRegion && (
          <div className="space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-900">Configured Rates</p>
              {activeRegion.rates.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No override rates — using default {activeRegion.defaultRate}%.
                </p>
              ) : (
                activeRegion.rates.map((rate) => {
                  let rateDescription = "General rate";
                  if (rate.rules.length > 0) {
                    rateDescription = rate.rules
                      .map((rl) => `${rl.reference}: ${rl.referenceId}`)
                      .join(", ");
                  } else if (rate.isDefault) {
                    rateDescription = "Default rate";
                  }

                  return (
                    <div
                      key={rate.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {rate.name}{" "}
                          <Badge variant="accent" className="ml-1">
                            {rate.rate}%
                          </Badge>
                        </p>
                        <p className="mt-0.5 text-slate-500">{rateDescription}</p>
                      </div>
                      <PermissionGate permission="settings:manage">
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={deleteRateMutation.isPending}
                          onClick={() => {
                            void confirm({
                              title: "Delete Tax Rate",
                              description: `Delete override tax rate "${rate.name}" (${rate.rate}%)?`,
                              confirmLabel: "Delete Rate",
                              onConfirm: async () => {
                                await deleteRateMutation.mutateAsync({
                                  regionId: activeRegion.id,
                                  rateId: rate.id,
                                });
                              },
                            });
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </PermissionGate>
                    </div>
                  );
                })
              )}
            </div>

            <PermissionGate permission="settings:manage">
              <form
                onSubmit={rateForm.handleSubmit(onCreateRate)}
                className="space-y-3 border-t border-slate-100 pt-4"
                noValidate
              >
                <p className="text-xs font-semibold text-slate-900">Add Override Rate</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Rate Name" required error={rateForm.formState.errors.name?.message}>
                    <Input {...rateForm.register("name")} placeholder="Reduced VAT" />
                  </Field>
                  <Field label="Rate (%)" required error={rateForm.formState.errors.rate?.message}>
                    <Input type="number" step="0.01" {...rateForm.register("rate")} />
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Target Rule">
                    <Controller
                      control={rateForm.control}
                      name="ruleReference"
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={(v) => field.onChange(v)}
                          options={[
                            { value: "none", label: "None (All)" },
                            { value: "product", label: "Product ID" },
                            { value: "product_category", label: "Category ID" },
                            { value: "product_type", label: "Product Type" },
                          ]}
                        />
                      )}
                    />
                  </Field>
                  <Field label="Target ID">
                    <Input {...rateForm.register("ruleReferenceId")} placeholder="prod_..." />
                  </Field>
                </div>

                <Button type="submit" size="sm" disabled={createRateMutation.isPending}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Rate
                </Button>
              </form>
            </PermissionGate>
          </div>
        )}
      </Drawer>
    </div>
  );
}
