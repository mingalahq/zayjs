import type { FulfillmentSetDTO, ServiceZoneDTO, StockLocationDTO } from "@zay/types";
import { Button, Drawer, Field, Input, Select } from "@zay/ui";
import { Controller, type UseFormReturn } from "react-hook-form";
import { CountryChipSelect, CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import type {
  FulfillmentSetFormValues,
  ServiceZoneFormValues,
  ShippingOptionFormValues,
} from "../schemas/settings-schema";

export interface ShippingDrawersProps {
  setDrawerOpen: boolean;
  zoneTarget: FulfillmentSetDTO | null;
  optionTarget: ServiceZoneDTO | null;
  locations: StockLocationDTO[];
  fulfillmentSetForm: UseFormReturn<FulfillmentSetFormValues>;
  zoneForm: UseFormReturn<ServiceZoneFormValues>;
  optionForm: UseFormReturn<ShippingOptionFormValues>;
  isCreatingSet: boolean;
  isCreatingZone: boolean;
  isCreatingOption: boolean;
  onClose: () => void;
  onCreateSet: (vals: FulfillmentSetFormValues) => void | Promise<void>;
  onCreateZone: (vals: ServiceZoneFormValues) => void | Promise<void>;
  onCreateOption: (vals: ShippingOptionFormValues) => void | Promise<void>;
}

export function ShippingDrawers({
  setDrawerOpen,
  zoneTarget,
  optionTarget,
  locations,
  fulfillmentSetForm,
  zoneForm,
  optionForm,
  isCreatingSet,
  isCreatingZone,
  isCreatingOption,
  onClose,
  onCreateSet,
  onCreateZone,
  onCreateOption,
}: ShippingDrawersProps) {
  return (
    <>
      <Drawer
        open={setDrawerOpen}
        onClose={onClose}
        title="New Fulfillment Set"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="fulfillment-set-form" disabled={isCreatingSet}>
              {isCreatingSet ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="fulfillment-set-form"
          onSubmit={fulfillmentSetForm.handleSubmit(onCreateSet)}
          className="space-y-4"
          noValidate
        >
          <Field label="Name" required error={fulfillmentSetForm.formState.errors.name?.message}>
            <Input {...fulfillmentSetForm.register("name")} placeholder="e.g. Yangon Delivery" />
          </Field>
          <Field label="Type">
            <Controller
              control={fulfillmentSetForm.control}
              name="type"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => field.onChange(v)}
                  options={[
                    { value: "shipping", label: "Shipping" },
                    { value: "pickup", label: "Local Pickup" },
                  ]}
                />
              )}
            />
          </Field>
          {locations.length > 0 && (
            <Field label="Link Stock Location" hint="Optional">
              <Controller
                control={fulfillmentSetForm.control}
                name="stockLocationId"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ""}
                    onValueChange={(v) => field.onChange(v)}
                    options={[
                      { value: "", label: "None" },
                      ...locations.map((l) => ({ value: l.id, label: l.name })),
                    ]}
                  />
                )}
              />
            </Field>
          )}
        </form>
      </Drawer>

      <Drawer
        open={Boolean(zoneTarget)}
        onClose={onClose}
        title={`Add Service Zone · ${zoneTarget?.name ?? ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="zone-form" disabled={isCreatingZone}>
              {isCreatingZone ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="zone-form"
          onSubmit={zoneForm.handleSubmit(onCreateZone)}
          className="space-y-4"
          noValidate
        >
          <Field label="Zone Name" required error={zoneForm.formState.errors.name?.message}>
            <Input {...zoneForm.register("name")} placeholder="e.g. Southeast Asia" />
          </Field>
          <Field label="Countries" required error={zoneForm.formState.errors.countryCodes?.message}>
            <Controller
              control={zoneForm.control}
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
        </form>
      </Drawer>

      <Drawer
        open={Boolean(optionTarget)}
        onClose={onClose}
        title={`Add Shipping Option · ${optionTarget?.name ?? ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="option-form" disabled={isCreatingOption}>
              {isCreatingOption ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="option-form"
          onSubmit={optionForm.handleSubmit(onCreateOption)}
          className="space-y-4"
          noValidate
        >
          <Field label="Option Name" required error={optionForm.formState.errors.name?.message}>
            <Input {...optionForm.register("name")} placeholder="e.g. Express Courier" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Amount (minor units)"
              required
              hint="500 = $5.00 or 3000 = 3,000 MMK"
              error={optionForm.formState.errors.amount?.message}
            >
              <Input type="number" {...optionForm.register("amount")} />
            </Field>
            <Field
              label="Currency"
              required
              error={optionForm.formState.errors.currencyCode?.message}
            >
              <Controller
                control={optionForm.control}
                name="currencyCode"
                render={({ field }) => (
                  <CurrencyCombobox
                    scope="store"
                    value={field.value}
                    onChange={field.onChange}
                    invalid={Boolean(optionForm.formState.errors.currencyCode)}
                    ariaLabel="Shipping Option Currency"
                  />
                )}
              />
            </Field>
          </div>
        </form>
      </Drawer>
    </>
  );
}
