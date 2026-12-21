import { IconPlus as Plus, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { TaxRateDTO, TaxRegionDTO } from "@zay/types";
import { Badge, Button, Checkbox, Drawer, Field, Input, Select } from "@zay/ui";
import { COUNTRY_OPTIONS } from "@zay/utils";
import { Controller, type UseFormReturn } from "react-hook-form";
import type { TaxRateFormValues, TaxRegionFormValues } from "../schemas/settings.schema";

export interface TaxDrawersProps {
  regionDrawerOpen: boolean;
  activeRegion: TaxRegionDTO | null;
  regionForm: UseFormReturn<TaxRegionFormValues>;
  rateForm: UseFormReturn<TaxRateFormValues>;
  isCreatingRegion: boolean;
  isCreatingRate: boolean;
  isDeletingRate: boolean;
  onClose: () => void;
  onCreateRegion: (vals: TaxRegionFormValues) => void | Promise<void>;
  onCreateRate: (vals: TaxRateFormValues) => void | Promise<void>;
  onRequestDeleteRate: (region: TaxRegionDTO, rate: TaxRateDTO) => void;
}

export function TaxDrawers({
  regionDrawerOpen,
  activeRegion,
  regionForm,
  rateForm,
  isCreatingRegion,
  isCreatingRate,
  isDeletingRate,
  onClose,
  onCreateRegion,
  onCreateRate,
  onRequestDeleteRate,
}: TaxDrawersProps) {
  return (
    <>
      <Drawer
        open={regionDrawerOpen}
        onClose={onClose}
        title="Create Tax Region"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="tax-region-form" disabled={isCreatingRegion}>
              {isCreatingRegion ? "Creating..." : "Create Region"}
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
              label="Country"
              required
              error={regionForm.formState.errors.countryCode?.message}
            >
              <Controller
                control={regionForm.control}
                name="countryCode"
                render={({ field }) => (
                  <Select
                    value={(field.value ?? "").toLowerCase()}
                    onValueChange={field.onChange}
                    options={[...COUNTRY_OPTIONS]}
                    placeholder="Select country"
                    invalid={Boolean(regionForm.formState.errors.countryCode)}
                  />
                )}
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
        onClose={onClose}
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
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-medium text-slate-900">
                          {rate.name}{" "}
                          <Badge variant="accent" className="ml-1">
                            {rate.rate}%
                          </Badge>
                        </p>
                        <p className="mt-0.5 break-all text-slate-500">{rateDescription}</p>
                      </div>
                      <PermissionGate permission="settings:manage">
                        <Button
                          size="sm"
                          variant="danger"
                          aria-label={`Delete tax rate ${rate.name}`}
                          className="shrink-0"
                          disabled={isDeletingRate}
                          onClick={() => onRequestDeleteRate(activeRegion, rate)}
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

                <Button type="submit" size="sm" disabled={isCreatingRate}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Rate
                </Button>
              </form>
            </PermissionGate>
          </div>
        )}
      </Drawer>
    </>
  );
}
