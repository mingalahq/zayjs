import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconGlobe as Globe,
  IconMapPin as MapPin,
  IconPlus as Plus,
  IconTrash as Trash2,
  IconTruck as Truck,
} from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { FulfillmentSetDTO, ServiceZoneDTO } from "@zay/types";
import { Button, Card, EmptyState, Input, PageHeader, Skeleton } from "@zay/ui";
import { useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { QueryErrorState } from "@/shared/components/QueryState";
import { ActionsMenu } from "@/shared/components/ActionsMenu";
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
  buildFulfillmentSetPayload,
  buildServiceZonePayload,
  buildShippingOptionPayload,
} from "../lib/settings-mappers";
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

  const handleCreateProfile = async (vals: ShippingProfileFormValues) => {
    await createProfileMutation.mutateAsync(vals);
    profileForm.reset({ name: "", type: "custom" });
  };

  const handleCreateSet = async (values: FulfillmentSetFormValues) => {
    await createSetMutation.mutateAsync(buildFulfillmentSetPayload(values));
    overlay.close();
    fulfillmentSetForm.reset({ name: "", type: "shipping", stockLocationId: "" });
  };

  const handleCreateZone = async (values: ServiceZoneFormValues) => {
    if (!zoneTarget) {
      return;
    }

    const payload = buildServiceZonePayload(values);
    if (!payload) {
      return;
    }

    await createZoneMutation.mutateAsync({
      fulfillmentSetId: zoneTarget.id,
      payload,
    });
    overlay.close();
    zoneForm.reset({ name: "", countryCodes: ["mm", "us"] });
  };

  const handleCreateOption = async (values: ShippingOptionFormValues) => {
    if (!optionTarget) {
      return;
    }

    await createOptionMutation.mutateAsync(buildShippingOptionPayload(optionTarget.id, values));
    overlay.close();
    optionForm.reset({
      name: "Standard Delivery",
      amount: 0,
      currencyCode: ADMIN_DEFAULTS.currencyCode,
    });
  };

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
        <QueryErrorState
          title="Unable to load fulfillment sets"
          error={setsQuery.error}
          onRetry={() => void setsQuery.refetch()}
        />
      );
    }

    if (sets.length === 0) {
      return (
        <EmptyState
          title="No fulfillment sets configured"
          description="Add service zones and checkout shipping rates."
          action={
            <PermissionGate permission="settings:manage">
              <Button onClick={() => overlay.open({ type: "create-set" })}>
                <Plus className="h-4 w-4" />
                Create
              </Button>
            </PermissionGate>
          }
        />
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
                    <span className="text-xs capitalize text-slate-500">{fulfillmentSet.type}</span>
                  </div>
                  <p className="break-all font-mono text-[11px] text-slate-400">
                    {fulfillmentSet.id}
                  </p>
                </div>
              </div>

              <PermissionGate permission="settings:manage">
                <ActionsMenu
                  ariaLabel={`Actions for fulfillment set ${fulfillmentSet.name}`}
                  groups={[
                    [
                      {
                        label: "Add Service Zone",
                        icon: <Globe className="h-3.5 w-3.5" />,
                        onSelect: () => overlay.open({ type: "create-zone", fulfillmentSet }),
                      },
                    ],
                    [
                      {
                        disabled: deleteSetMutation.isPending,
                        destructive: true,
                        label: "Delete",
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        onSelect: () => {
                          void confirm({
                            title: "Delete Fulfillment Set",
                            description: `Delete "${fulfillmentSet.name}" and its service zones and shipping options?`,
                            confirmLabel: "Delete",
                            onConfirm: async () => {
                              await deleteSetMutation.mutateAsync(fulfillmentSet.id);
                            },
                          });
                        },
                      },
                    ],
                  ]}
                />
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
                        {zone.geoZones.length > 0 && (
                          <span className="text-xs text-slate-500">
                            {zone.geoZones.map((gz) => gz.countryCode.toUpperCase()).join(", ")}
                          </span>
                        )}
                      </div>
                      <PermissionGate permission="settings:manage">
                        <ActionsMenu
                          ariaLabel={`Actions for service zone ${zone.name}`}
                          groups={[
                            [
                              {
                                label: "Add Shipping Option",
                                icon: <Plus className="h-3.5 w-3.5" />,
                                onSelect: () =>
                                  overlay.open({ type: "create-option", serviceZone: zone }),
                              },
                            ],
                            [
                              {
                                disabled: deleteZoneMutation.isPending,
                                destructive: true,
                                label: "Delete",
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                onSelect: () => {
                                  void confirm({
                                    title: "Delete Service Zone",
                                    description: `Delete service zone "${zone.name}" and its shipping options?`,
                                    confirmLabel: "Delete",
                                    onConfirm: async () => {
                                      await deleteZoneMutation.mutateAsync({
                                        fulfillmentSetId: fulfillmentSet.id,
                                        zoneId: zone.id,
                                      });
                                    },
                                  });
                                },
                              },
                            ],
                          ]}
                        />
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
                                <ActionsMenu
                                  ariaLabel={`Actions for shipping option ${opt.name}`}
                                  groups={[
                                    [
                                      {
                                        disabled: deleteOptionMutation.isPending,
                                        destructive: true,
                                        label: "Delete",
                                        icon: <Trash2 className="h-3.5 w-3.5" />,
                                        onSelect: () => {
                                          void confirm({
                                            title: "Delete Shipping Option",
                                            description: `Delete shipping option "${opt.name}"?`,
                                            confirmLabel: "Delete",
                                            onConfirm: async () => {
                                              await deleteOptionMutation.mutateAsync(opt.id);
                                            },
                                          });
                                        },
                                      },
                                    ],
                                  ]}
                                />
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
              Create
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
              onSubmit={profileForm.handleSubmit(handleCreateProfile)}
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
                Add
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
          <QueryErrorState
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
                  <span className="text-slate-500">{p.type}</span>
                  <PermissionGate permission="settings:manage">
                    <ActionsMenu
                      ariaLabel={`Actions for shipping profile ${p.name}`}
                      groups={[
                        [
                          {
                            disabled: deleteProfileMutation.isPending,
                            destructive: true,
                            label: "Delete",
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            onSelect: () => {
                              void confirm({
                                title: "Delete Shipping Profile",
                                description: `Delete shipping profile "${p.name}"?`,
                                confirmLabel: "Delete",
                                onConfirm: async () => {
                                  await deleteProfileMutation.mutateAsync(p.id);
                                },
                              });
                            },
                          },
                        ],
                      ]}
                    />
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
        onCreateSet={handleCreateSet}
        onCreateZone={handleCreateZone}
        onCreateOption={handleCreateOption}
      />
    </div>
  );
}
