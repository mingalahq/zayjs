import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconGlobe as Globe,
  IconMapPin as MapPin,
  IconPlus as Plus,
  IconTrash as Trash2,
  IconTruck as Truck,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { FulfillmentSetDTO, ServiceZoneDTO } from "@zay/types";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Skeleton } from "@zay/ui";
import { useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { QueryErrorCard } from "@/shared/components/QueryState";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatMinorAmount } from "@/shared/lib/format";
import { ShippingDrawers } from "../components/ShippingDrawers";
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
} from "../schemas/settings-schema";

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

  const fulfillmentSetForm = useForm<FulfillmentSetFormValues>({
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
    fulfillmentSetForm.reset({ name: "", type: "shipping", stockLocationId: "" });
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
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="h-8 w-32 rounded-xl" />
          </div>
          <div className="space-y-3">
            {["z-1", "z-2"].map((key) => (
              <div key={key} className="space-y-2 rounded-xl bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-7 w-24 rounded-lg" />
                </div>
                <Skeleton className="h-10 w-full rounded-lg" />
              </div>
            ))}
          </div>
        </Card>
      );
    }

    if (setsQuery.isError) {
      return (
        <QueryErrorCard
          title="Unable to load fulfillment sets"
          error={setsQuery.error}
          onRetry={() => void setsQuery.refetch()}
        />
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
        {sets.map((fulfillmentSet) => (
          <Card key={fulfillmentSet.id} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                  <Truck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="break-words text-sm font-semibold text-slate-900">
                      {fulfillmentSet.name}
                    </h2>
                    <Badge variant="accent">{fulfillmentSet.type}</Badge>
                  </div>
                  <p className="break-all font-mono text-[11px] text-slate-400">
                    {fulfillmentSet.id}
                  </p>
                </div>
              </div>

              <PermissionGate permission="settings:manage">
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      overlay.open({ type: "create-zone", fulfillmentSet: fulfillmentSet })
                    }
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Add Service Zone
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`Delete fulfillment set ${fulfillmentSet.name}`}
                    disabled={deleteSetMutation.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Fulfillment Set",
                        description: `Delete "${fulfillmentSet.name}" and its service zones and shipping options?`,
                        confirmLabel: "Delete Set",
                        onConfirm: async () => {
                          await deleteSetMutation.mutateAsync(fulfillmentSet.id);
                        },
                      });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </PermissionGate>
            </div>

            {fulfillmentSet.serviceZones.length === 0 ? (
              <p className="text-xs text-slate-400">
                No service zones yet. Add a zone to define supported countries and shipping rates.
              </p>
            ) : (
              <div className="space-y-3">
                {fulfillmentSet.serviceZones.map((zone) => (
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
                            aria-label={`Delete service zone ${zone.name}`}
                            disabled={deleteZoneMutation.isPending}
                            onClick={() => {
                              void confirm({
                                title: "Delete Service Zone",
                                description: `Delete service zone "${zone.name}" and its shipping options?`,
                                confirmLabel: "Delete Zone",
                                onConfirm: async () => {
                                  await deleteZoneMutation.mutateAsync({
                                    fulfillmentSetId: fulfillmentSet.id,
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
                            className="flex items-center justify-between gap-3 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="break-words font-medium text-slate-900">{opt.name}</p>
                              <p className="break-words text-slate-500">
                                Provider: {opt.providerId} · {opt.priceType}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2.5">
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
                aria-label="Shipping profile name"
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

        {profilesQuery.isLoading && (
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-7 w-28 rounded-xl" />
            <Skeleton className="h-7 w-24 rounded-xl" />
          </div>
        )}

        {!profilesQuery.isLoading && profilesQuery.isError && (
          <QueryErrorCard
            title="Unable to load shipping profiles"
            error={profilesQuery.error}
            onRetry={() => void profilesQuery.refetch()}
          />
        )}

        {!profilesQuery.isLoading && !profilesQuery.isError && (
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
        )}
      </Card>

      {renderFulfillmentSets()}

      <ShippingDrawers
        setDrawerOpen={setDrawerOpen}
        zoneTarget={zoneTarget}
        optionTarget={optionTarget}
        locations={locations}
        fulfillmentSetForm={fulfillmentSetForm}
        zoneForm={zoneForm}
        optionForm={optionForm}
        isCreatingSet={createSetMutation.isPending}
        isCreatingZone={createZoneMutation.isPending}
        isCreatingOption={createOptionMutation.isPending}
        onClose={overlay.close}
        onCreateSet={onCreateSet}
        onCreateZone={onCreateZone}
        onCreateOption={onCreateOption}
      />
    </div>
  );
}
