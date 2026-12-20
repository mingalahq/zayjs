import { zodResolver } from "@hookform/resolvers/zod";
import { IconBuildingStore as Store } from "@tabler/icons-react";
import { PermissionGate, PluginSlot } from "@zay/admin-sdk";
import { Button, Card, Field, Input, PageHeader, Select, Skeleton } from "@zay/ui";
import { DEFAULT_CURRENCY_CODE, DEFAULT_SUPPORTED_CURRENCY_CODES } from "@zay/utils";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { AuditLogSection } from "@/shared/components/AuditLogSection";
import { CurrencyChipSelect, CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import { QueryErrorCard, SectionTableLoadingSkeleton } from "@/shared/components/QueryState";
import {
  useRegionsList,
  useSalesChannelsList,
  useStockLocationsList,
  useStoreSettings,
  useUpdateStoreSettings,
} from "../hooks/useSettings";
import { type StoreFormValues, storeFormSchema } from "../schemas/settings.schema";

export function StoreSettingsPage() {
  const storeQuery = useStoreSettings();
  const regionsQuery = useRegionsList();
  const channelsQuery = useSalesChannelsList();
  const locationsQuery = useStockLocationsList();
  const saveMutation = useUpdateStoreSettings();

  const form = useForm<StoreFormValues>({
    resolver: zodResolver(storeFormSchema),
    defaultValues: {
      name: "",
      defaultCurrencyCode: DEFAULT_CURRENCY_CODE,
      supportedCurrencyCodes: [...DEFAULT_SUPPORTED_CURRENCY_CODES],
      defaultRegionId: "",
      defaultSalesChannelId: "",
      defaultLocationId: "",
    },
  });

  useEffect(() => {
    const store = storeQuery.data?.store;

    if (!store || form.formState.isDirty) {
      return;
    }

    form.reset({
      name: store.name,
      defaultCurrencyCode: store.defaultCurrencyCode,
      supportedCurrencyCodes: store.supportedCurrencyCodes,
      defaultRegionId: store.defaultRegionId ?? "",
      defaultSalesChannelId: store.defaultSalesChannelId ?? "",
      defaultLocationId: store.defaultLocationId ?? "",
    });
  }, [form, storeQuery.data]);

  function onSubmit(vals: StoreFormValues) {
    const defaultCode = vals.defaultCurrencyCode.toLowerCase();
    const supported = Array.from(
      new Set([defaultCode, ...vals.supportedCurrencyCodes.map((c) => c.toLowerCase())]),
    );
    saveMutation.mutate({
      name: vals.name,
      defaultCurrencyCode: defaultCode,
      supportedCurrencyCodes: supported,
      defaultRegionId: vals.defaultRegionId || null,
      defaultSalesChannelId: vals.defaultSalesChannelId || null,
      defaultLocationId: vals.defaultLocationId || null,
    });
  }

  const regionOptions = [
    { value: "", label: "None" },
    ...(regionsQuery.data?.regions ?? []).map((r) => ({
      value: r.id,
      label: `${r.name} (${r.currencyCode.toUpperCase()})`,
    })),
  ];

  const channelOptions = [
    { value: "", label: "None" },
    ...(channelsQuery.data?.sales_channels ?? []).map((sc) => ({
      value: sc.id,
      label: sc.name,
    })),
  ];

  const locationOptions = [
    { value: "", label: "None" },
    ...(locationsQuery.data?.stock_locations ?? []).map((loc) => ({
      value: loc.id,
      label: loc.name,
    })),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Store Profile"
        description="Manage store name, currencies, and defaults."
      />
      <PluginSlot name="settings.details.before" />

      {storeQuery.error ? (
        <QueryErrorCard error={storeQuery.error} onRetry={() => void storeQuery.refetch()} />
      ) : (
        <Card className="max-w-2xl space-y-5">
          {storeQuery.isLoading ? (
            <div className="space-y-5">
              <div className="flex items-center gap-2.5">
                <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-64 max-w-full" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-10 w-full rounded-xl" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                </div>
                <div className="space-y-1.5">
                  <Skeleton className="h-3 w-36" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                {["reg", "sc", "loc"].map((key) => (
                  <div key={key} className="space-y-1.5">
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-10 w-full rounded-xl" />
                  </div>
                ))}
              </div>
              <div className="flex justify-end pt-2">
                <Skeleton className="h-9 w-36 rounded-xl" />
              </div>
            </div>
          ) : (
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" noValidate>
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
                  <Store className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">General Storefront</h2>
                  <p className="text-xs text-slate-500">
                    Defaults used when creating new carts, regions, and channels.
                  </p>
                </div>
              </div>

              <Field label="Store Name" required error={form.formState.errors.name?.message}>
                <Input {...form.register("name")} />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Default Currency"
                  required
                  error={form.formState.errors.defaultCurrencyCode?.message}
                >
                  <Controller
                    control={form.control}
                    name="defaultCurrencyCode"
                    render={({ field }) => (
                      <CurrencyCombobox
                        scope="all"
                        value={field.value}
                        onChange={(nextCode) => {
                          field.onChange(nextCode);
                          const currentSupported = form.getValues("supportedCurrencyCodes");

                          if (nextCode && !currentSupported.includes(nextCode)) {
                            form.setValue("supportedCurrencyCodes", [
                              nextCode,
                              ...currentSupported,
                            ]);
                          }
                        }}
                        invalid={Boolean(form.formState.errors.defaultCurrencyCode)}
                        ariaLabel="Default Currency"
                      />
                    )}
                  />
                </Field>
                <Field
                  label="Supported Currencies"
                  error={form.formState.errors.supportedCurrencyCodes?.message}
                >
                  <Controller
                    control={form.control}
                    name="supportedCurrencyCodes"
                    render={({ field }) => (
                      <CurrencyChipSelect
                        value={field.value}
                        onChange={field.onChange}
                        lockedCodes={[form.watch("defaultCurrencyCode")]}
                      />
                    )}
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Default Region">
                  <Controller
                    control={form.control}
                    name="defaultRegionId"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={regionOptions}
                      />
                    )}
                  />
                </Field>

                <Field label="Default Sales Channel">
                  <Controller
                    control={form.control}
                    name="defaultSalesChannelId"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={channelOptions}
                      />
                    )}
                  />
                </Field>

                <Field label="Default Stock Location">
                  <Controller
                    control={form.control}
                    name="defaultLocationId"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        options={locationOptions}
                      />
                    )}
                  />
                </Field>
              </div>

              <PermissionGate permission="settings:manage">
                <div className="flex justify-end pt-2">
                  <Button type="submit" disabled={saveMutation.isPending}>
                    {saveMutation.isPending ? "Saving..." : "Save Store Profile"}
                  </Button>
                </div>
              </PermissionGate>
            </form>
          )}
        </Card>
      )}

      {storeQuery.isLoading ? (
        <SectionTableLoadingSkeleton />
      ) : (
        storeQuery.data?.store && (
          <AuditLogSection
            resourceType="store"
            resourceId={storeQuery.data.store.id}
            title="Change History"
            emptyMessage="No store settings changes recorded yet."
          />
        )
      )}

      <PluginSlot name="settings.details.after" />
    </div>
  );
}
