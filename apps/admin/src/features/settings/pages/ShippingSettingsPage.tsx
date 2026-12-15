import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { FulfillmentSetDTO, ServiceZoneDTO } from "@zay/types";
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
} from "@zay/ui";
import { Globe, MapPin, Plus, Trash2, Truck } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { CountryChipSelect, CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatMinorAmount } from "@/shared/lib/format";
import {
  useFulfillmentSets,
  useShippingMutations,
  useShippingProfiles,
} from "../hooks/useOperations";
import { useStockLocationsList } from "../hooks/useSettings";
import {
  type FulfillmentSetFormValues,
  fulfillmentSetFormSchema,
  type ServiceZoneFormValues,
  type ShippingOptionFormValues,
  type ShippingProfileFormValues,
  serviceZoneFormSchema,
  shippingOptionFormSchema,
  shippingProfileFormSchema,
} from "../schemas/settings.schema";

type ShippingOverlay =
  | { type: "create-set" }
  | { type: "create-zone"; fulfillmentSet: FulfillmentSetDTO }
  | { type: "create-option"; serviceZone: ServiceZoneDTO };

export function ShippingSettingsPage() {
  const confirm = useConfirm();
  const overlay = useDisclosure<ShippingOverlay>();

  const activeOverlay = overlay.data;
  const setDrawerOpen = activeOverlay?.type === "create-set";
  const zoneTarget = activeOverlay?.type === "create-zone" ? activeOverlay.fulfillmentSet : null;
  const optionTarget = activeOverlay?.type === "create-option" ? activeOverlay.serviceZone : null;

  const profilesQuery = useShippingProfiles();
  const setsQuery = useFulfillmentSets();
  const locationsQuery = useStockLocationsList();
  const {
    createProfileMutation,
    deleteProfileMutation,
    createSetMutation,
    deleteSetMutation,
    createZoneMutation,
    deleteZoneMutation,
    createOptionMutation,
    deleteOptionMutation,
  } = useShippingMutations();

  const profileForm = useForm<ShippingProfileFormValues>({
    resolver: zodResolver(shippingProfileFormSchema),
    defaultValues: { name: "", type: "custom" },
  });

  const fsetForm = useForm<FulfillmentSetFormValues>({
    resolver: zodResolver(fulfillmentSetFormSchema),
    defaultValues: { name: "", type: "shipping", stockLocationId: "" },
  });

  const zoneForm = useForm<ServiceZoneFormValues>({
    resolver: zodResolver(serviceZoneFormSchema),
    defaultValues: { name: "", countryCodes: ["mm", "us"] },
  });

  const optionForm = useForm<ShippingOptionFormValues>({
    resolver: zodResolver(shippingOptionFormSchema),
    defaultValues: {
      name: "Standard Delivery",
      amount: 0,
      currencyCode: ADMIN_DEFAULTS.currencyCode,
    },
  });

  const profiles = profilesQuery.data?.shipping_profiles ?? [];
  const sets = setsQuery.data?.fulfillment_sets ?? [];
  const locations = locationsQuery.data?.stock_locations ?? [];

  async function onCreateProfile(vals: ShippingProfileFormValues) {
    await createProfileMutation.mutateAsync(vals);
    profileForm.reset({ name: "", type: "custom" });
  }

  async function onCreateSet(vals: FulfillmentSetFormValues) {
    await createSetMutation.mutateAsync({
      name: vals.name,
      type: vals.type,
      stockLocationId: vals.stockLocationId || undefined,
    });
    overlay.close();
    fsetForm.reset({ name: "", type: "shipping", stockLocationId: "" });
  }

  async function onCreateZone(vals: ServiceZoneFormValues) {
    if (!zoneTarget) {
      return;
    }

    const codes = vals.countryCodes
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length === 2);

    if (codes.length === 0) {
      return;
    }

    await createZoneMutation.mutateAsync({
      fulfillmentSetId: zoneTarget.id,
      payload: {
        name: vals.name,
        geoZones: codes.map((countryCode) => ({ type: "country", countryCode })),
      },
    });
    overlay.close();
    zoneForm.reset({ name: "", countryCodes: ["mm", "us"] });
  }

  async function onCreateOption(vals: ShippingOptionFormValues) {
    if (!optionTarget) {
      return;
    }

    await createOptionMutation.mutateAsync({
      serviceZoneId: optionTarget.id,
      name: vals.name,
      amount: vals.amount,
      currencyCode: vals.currencyCode.toLowerCase(),
      shippingProfileId: vals.shippingProfileId || null,
    });
    overlay.close();
    optionForm.reset({
      name: "Standard Delivery",
      amount: 0,
      currencyCode: ADMIN_DEFAULTS.currencyCode,
    });
  }

  const renderFulfillmentSets = () => {
    if (setsQuery.isLoading) {
      return (
        <Card className="space-y-3">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-24 w-full" />
        </Card>
      );
    }

    if (sets.length === 0) {
      return (
        <Card>
          <EmptyState
            title="No fulfillment sets configured"
            description="Add service zones and checkout shipping rates."
            action={
              <PermissionGate permission="settings:manage">
                <Button onClick={() => overlay.open({ type: "create-set" })}>
                  <Plus className="h-4 w-4" />
                  New Fulfillment Set
                </Button>
              </PermissionGate>
            }
          />
        </Card>
      );
    }

    return (
      <div className="space-y-4">
        {sets.map((fset) => (
          <Card key={fset.id} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                  <Truck className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{fset.name}</h3>
                    <Badge variant="accent">{fset.type}</Badge>
                  </div>
                  <p className="font-mono text-[11px] text-slate-400">{fset.id}</p>
                </div>
              </div>

              <PermissionGate permission="settings:manage">
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => overlay.open({ type: "create-zone", fulfillmentSet: fset })}
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Add Service Zone
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={deleteSetMutation.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Fulfillment Set",
                        description: `Delete "${fset.name}" and its service zones and shipping options?`,
                        confirmLabel: "Delete Set",
                        onConfirm: async () => {
                          await deleteSetMutation.mutateAsync(fset.id);
                        },
                      });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </PermissionGate>
            </div>

            {fset.serviceZones.length === 0 ? (
              <p className="text-xs text-slate-400">
                No service zones yet. Add a zone to define supported countries and shipping rates.
              </p>
            ) : (
              <div className="space-y-3">
                {fset.serviceZones.map((zone) => (
                  <div
                    key={zone.id}
                    className="space-y-3 rounded-xl bg-slate-50/80 p-4 ring-1 ring-slate-200/70"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <MapPin className="h-3.5 w-3.5 text-slate-500" />
                        <span className="text-xs font-semibold text-slate-900">{zone.name}</span>
                        {zone.geoZones.map((gz) => (
                          <Badge key={gz.countryCode} variant="neutral">
                            {gz.countryCode.toUpperCase()}
                          </Badge>
                        ))}
                      </div>
                      <PermissionGate permission="settings:manage">
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              overlay.open({ type: "create-option", serviceZone: zone })
                            }
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Option
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={deleteZoneMutation.isPending}
                            onClick={() => {
                              void confirm({
                                title: "Delete Service Zone",
                                description: `Delete service zone "${zone.name}" and its shipping options?`,
                                confirmLabel: "Delete Zone",
                                onConfirm: async () => {
                                  await deleteZoneMutation.mutateAsync({
                                    fulfillmentSetId: fset.id,
                                    zoneId: zone.id,
                                  });
                                },
                              });
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </PermissionGate>
                    </div>

                    {zone.shippingOptions.length > 0 && (
                      <div className="divide-y divide-slate-200/60 rounded-lg bg-white px-3.5">
                        {zone.shippingOptions.map((opt) => (
                          <div
                            key={opt.id}
                            className="flex items-center justify-between py-2.5 text-xs"
                          >
                            <div>
                              <p className="font-medium text-slate-900">{opt.name}</p>
                              <p className="text-slate-500">
                                Provider: {opt.providerId} · {opt.priceType}
                              </p>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <span className="font-semibold text-slate-900">
                                {formatMinorAmount(opt.amount, opt.currencyCode)}
                              </span>
                              <PermissionGate permission="settings:manage">
                                <button
                                  type="button"
                                  aria-label="Delete option"
                                  disabled={deleteOptionMutation.isPending}
                                  onClick={() => {
                                    void confirm({
                                      title: "Delete Shipping Option",
                                      description: `Delete shipping option "${opt.name}"?`,
                                      confirmLabel: "Delete Option",
                                      onConfirm: async () => {
                                        await deleteOptionMutation.mutateAsync(opt.id);
                                      },
                                    });
                                  }}
                                  className="cursor-pointer text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </PermissionGate>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Shipping & Service Zones"
        description="Configure shipping profiles, fulfillment sets, geo zones, and delivery options."
        actions={
          <PermissionGate permission="settings:manage">
            <Button onClick={() => overlay.open({ type: "create-set" })}>
              <Plus className="h-4 w-4" />
              New Fulfillment Set
            </Button>
          </PermissionGate>
        }
      />

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Shipping Profiles</h2>
            <p className="text-xs text-slate-500">
              Group products by fulfillment handling requirements.
            </p>
          </div>
          <PermissionGate permission="settings:manage">
            <form
              onSubmit={profileForm.handleSubmit(onCreateProfile)}
              className="flex flex-wrap items-center gap-2"
              noValidate
            >
              <Input
                {...profileForm.register("name")}
                placeholder="e.g. Fragile Goods"
                className="h-8 w-44 text-xs"
              />
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={createProfileMutation.isPending}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Profile
              </Button>
            </form>
          </PermissionGate>
        </div>

        <div className="flex flex-wrap gap-2">
          {profiles.length === 0 ? (
            <span className="text-xs text-slate-400">No shipping profiles yet.</span>
          ) : (
            profiles.map((p) => (
              <div
                key={p.id}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
              >
                <span className="font-medium text-slate-800">{p.name}</span>
                <Badge variant="neutral">{p.type}</Badge>
                <PermissionGate permission="settings:manage">
                  <button
                    type="button"
                    aria-label="Delete profile"
                    disabled={deleteProfileMutation.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Shipping Profile",
                        description: `Delete shipping profile "${p.name}"?`,
                        confirmLabel: "Delete Profile",
                        onConfirm: async () => {
                          await deleteProfileMutation.mutateAsync(p.id);
                        },
                      });
                    }}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </PermissionGate>
              </div>
            ))
          )}
        </div>
      </Card>

      {renderFulfillmentSets()}

      <Drawer
        open={setDrawerOpen}
        onClose={overlay.close}
        title="New Fulfillment Set"
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="fset-form" disabled={createSetMutation.isPending}>
              Create Set
            </Button>
          </>
        }
      >
        <form
          id="fset-form"
          onSubmit={fsetForm.handleSubmit(onCreateSet)}
          className="space-y-4"
          noValidate
        >
          <Field label="Name" required error={fsetForm.formState.errors.name?.message}>
            <Input {...fsetForm.register("name")} placeholder="e.g. Yangon Delivery" />
          </Field>
          <Field label="Type">
            <Controller
              control={fsetForm.control}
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
                control={fsetForm.control}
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
        onClose={overlay.close}
        title={`Add Service Zone · ${zoneTarget?.name ?? ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="zone-form" disabled={createZoneMutation.isPending}>
              Add Zone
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
        onClose={overlay.close}
        title={`Add Shipping Option · ${optionTarget?.name ?? ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="option-form" disabled={createOptionMutation.isPending}>
              Create Option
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
    </div>
  );
}
