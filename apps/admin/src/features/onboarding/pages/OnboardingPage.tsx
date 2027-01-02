import {
  IconArrowRight as ArrowRight,
  IconCheck as Check,
  IconGlobe as Globe,
  IconPackage as Package,
  IconSparkles as Sparkles,
  IconBuildingStore as Store,
} from "@tabler/icons-react";
import type { RegionDTO } from "@zay/types";
import { Button, Card, Field, Input, Select, ZayLogo } from "@zay/ui";
import { getCurrencyDecimals } from "@zay/utils";
import type { FormEvent } from "react";
import { Controller, type UseFormReturn } from "react-hook-form";
import { APP_NAME } from "@/shared/constants/brand";
import { COUNTRY_OPTIONS, CURRENCY_OPTIONS } from "../constants/onboarding-constants";
import { type OnboardingFormValues, useOnboarding } from "../hooks/useOnboarding";

const STEPS = [
  { key: "store", title: "Store", icon: Store },
  { key: "region", title: "Region", icon: Globe },
  { key: "product", title: "First Product", icon: Package },
] as const;

function getStepLabelClassName(active: boolean, done: boolean): string {
  if (active) {
    return "truncate font-semibold text-slate-900";
  }

  if (done) {
    return "truncate font-medium text-slate-700";
  }

  return "truncate text-slate-400";
}

function getPublishButtonLabel(isPending: boolean, hasProductTitle: boolean): string {
  if (isPending) {
    return "Publishing...";
  }

  return hasProductTitle ? "Publish" : "Finish";
}

function OnboardingStoreStep({
  isPending,
  form,
  onSubmit,
}: {
  isPending: boolean;
  form: UseFormReturn<OnboardingFormValues>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Card className="space-y-6">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
          <Sparkles className="h-3 w-3" />
          Welcome to {APP_NAME}
        </div>
        <h1 className="pt-1 text-xl font-semibold tracking-tight text-slate-900">
          Name your store
        </h1>
        <p className="text-xs text-slate-500">
          Your store name and default currency are shown automatically on your storefront.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Store Name" required>
          <Input {...form.register("storeName")} placeholder="MGL Essentials" />
        </Field>

        <Field label="Default Currency">
          <Controller
            control={form.control}
            name="defaultCurrency"
            render={({ field }) => (
              <Select
                ariaLabel="Default Currency"
                value={field.value}
                onValueChange={field.onChange}
                options={CURRENCY_OPTIONS}
              />
            )}
          />
        </Field>

        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
            {isPending ? "Saving..." : "Continue"}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </Card>
  );
}

function OnboardingRegionStep({
  isRegionFormOpen,
  isCreatingRegion,
  form,
  regions,
  onCloseRegionForm,
  onContinue,
  onCreateRegion,
  onOpenRegionForm,
  onRegionCountryChange,
}: {
  isRegionFormOpen: boolean;
  isCreatingRegion: boolean;
  form: UseFormReturn<OnboardingFormValues>;
  regions: readonly RegionDTO[];
  onCloseRegionForm: () => void;
  onContinue: () => void;
  onCreateRegion: (event: FormEvent<HTMLFormElement>) => void;
  onOpenRegionForm: () => void;
  onRegionCountryChange: (countryCode: string) => void;
}) {
  return (
    <Card className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Regions &amp; currencies
        </h1>
        <p className="text-xs text-slate-500">
          Regions control where you ship, tax rules, and storefront currency selection.
        </p>
      </div>

      <div className="space-y-2.5">
        {regions.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
            No regions configured yet. Add your first region below.
          </p>
        ) : (
          regions.map((region) => (
            <div
              key={region.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-slate-900">{region.name}</p>
                <p className="text-xs text-slate-500">
                  {region.countries.map((country) => country.displayName).join(", ") ||
                    "All countries"}
                </p>
              </div>
              <span className="text-xs font-medium text-slate-500">
                {region.currencyCode.toUpperCase()}
              </span>
            </div>
          ))
        )}
      </div>

      {isRegionFormOpen ? (
        <form onSubmit={onCreateRegion} className="space-y-3 rounded-2xl bg-slate-50 p-4">
          <p className="text-xs font-semibold text-slate-900">Add a region</p>
          <Field label="Region Name" required>
            <Input
              {...form.register("regionName")}
              placeholder="Southeast Asia"
              className="bg-white"
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Currency">
              <Controller
                control={form.control}
                name="regionCurrency"
                render={({ field }) => (
                  <Select
                    ariaLabel="Region currency"
                    value={field.value}
                    onValueChange={field.onChange}
                    options={CURRENCY_OPTIONS}
                    className="bg-white"
                  />
                )}
              />
            </Field>
            <Field label="Primary Country">
              <Controller
                control={form.control}
                name="regionCountry"
                render={({ field }) => (
                  <Select
                    ariaLabel="Primary Country"
                    value={field.value}
                    onValueChange={onRegionCountryChange}
                    options={COUNTRY_OPTIONS}
                    className="bg-white"
                  />
                )}
              />
            </Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button type="button" size="sm" variant="secondary" onClick={onCloseRegionForm}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isCreatingRegion}>
              {isCreatingRegion ? "Adding..." : "Add"}
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="secondary" size="sm" onClick={onOpenRegionForm}>
          Add
        </Button>
      )}

      <div className="flex justify-end border-t border-slate-100 pt-4">
        <Button type="button" onClick={onContinue} className="w-full sm:w-auto">
          Continue
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </Card>
  );
}

function OnboardingProductStep({
  isPending,
  defaultCurrency,
  priceUnitHint,
  productTitle,
  form,
  onSkip,
  onSubmit,
}: {
  isPending: boolean;
  defaultCurrency: string;
  priceUnitHint?: string;
  productTitle: string;
  form: UseFormReturn<OnboardingFormValues>;
  onSkip: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Card className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Add your first product
        </h1>
        <p className="text-xs text-slate-500">
          Publish a quick starter product right now, or skip and add products later.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Product Title">
          <Input {...form.register("productTitle")} placeholder="Classic Cotton T-Shirt" />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={`Price (${defaultCurrency.toUpperCase()})`} hint={priceUnitHint}>
            <Input
              type="number"
              step="any"
              min="0"
              {...form.register("productPrice")}
              placeholder={getCurrencyDecimals(defaultCurrency) === 0 ? "25000" : "29.99"}
            />
          </Field>
          <Field label="SKU (optional)">
            <Input {...form.register("productSku")} placeholder="TSHIRT-001" />
          </Field>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onSkip} className="w-full sm:w-auto">
            Skip
          </Button>
          <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
            {getPublishButtonLabel(isPending, Boolean(productTitle.trim()))}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function OnboardingPage() {
  const {
    step,
    setStep,
    form,
    regions,
    updateStoreMutation,
    createRegionMutation,
    createProductMutation,
    defaultCurrency,
    productTitle,
    regionDisclosure,
    handleRegionCountryChange,
    finishOnboarding,
    handleSaveStore,
    handleCreateRegion,
    handleCreateProduct,
    priceUnitHint,
  } = useOnboarding();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-xl space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ZayLogo variant="admin" size={36} />
            <div>
              <p className="text-sm font-semibold text-slate-900">Store Setup</p>
              <p className="text-xs text-slate-500">
                Step {step + 1} of {STEPS.length}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={updateStoreMutation.isPending}
            onClick={() => void finishOnboarding()}
            className="cursor-pointer text-xs font-medium text-slate-500 transition hover:text-slate-900 disabled:opacity-50"
          >
            Skip setup →
          </button>
        </div>

        <ol className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="Onboarding steps">
          {STEPS.map((stepConfig, index) => {
            const Icon = stepConfig.icon;
            const done = index < step;
            const active = index === step;

            return (
              <li key={stepConfig.key} className="space-y-1.5">
                <div
                  className={
                    index <= step
                      ? "h-1.5 w-full rounded-full bg-slate-900 transition-colors"
                      : "h-1.5 w-full rounded-full bg-slate-200 transition-colors"
                  }
                />
                <div className="flex items-center gap-1.5 text-xs">
                  <span
                    className={
                      done || active
                        ? "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white"
                        : "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-500"
                    }
                  >
                    {done ? <Check className="h-2.5 w-2.5" /> : <Icon className="h-2.5 w-2.5" />}
                  </span>
                  <span className={getStepLabelClassName(active, done)}>{stepConfig.title}</span>
                </div>
              </li>
            );
          })}
        </ol>

        {step === 0 && (
          <OnboardingStoreStep
            isPending={updateStoreMutation.isPending}
            form={form}
            onSubmit={(event) => void handleSaveStore(event)}
          />
        )}

        {step === 1 && (
          <OnboardingRegionStep
            isRegionFormOpen={regionDisclosure.isOpen}
            isCreatingRegion={createRegionMutation.isPending}
            form={form}
            regions={regions}
            onCloseRegionForm={regionDisclosure.close}
            onContinue={() => setStep(2)}
            onCreateRegion={(event) => void handleCreateRegion(event)}
            onOpenRegionForm={regionDisclosure.open}
            onRegionCountryChange={handleRegionCountryChange}
          />
        )}

        {step === 2 && (
          <OnboardingProductStep
            isPending={createProductMutation.isPending}
            defaultCurrency={defaultCurrency}
            priceUnitHint={priceUnitHint}
            productTitle={productTitle}
            form={form}
            onSkip={finishOnboarding}
            onSubmit={(event) => void handleCreateProduct(event)}
          />
        )}
      </div>
    </main>
  );
}
