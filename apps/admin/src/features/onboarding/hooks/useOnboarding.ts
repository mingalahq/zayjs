import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import { useToast } from "@zay/ui";
import {
  DEFAULT_COUNTRY_CODE,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_CODES,
  getCurrencyDecimals,
  getSuggestedCurrencyForCountry,
  toMinorAmount,
  toRegionCountryInput,
} from "@zay/utils";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { productsApi } from "@/features/products/api/products-api";
import {
  useRegionMutations,
  useRegionsList,
  useSalesChannelsList,
  useStoreSettings,
  useUpdateStoreSettings,
} from "@/features/settings/hooks/useSettings";
import { queryKeys } from "@/shared/api/query-keys";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { getErrorMessage } from "@/shared/lib/format";

export interface OnboardingFormValues {
  storeName: string;
  defaultCurrency: string;
  regionName: string;
  regionCurrency: string;
  regionCountry: string;
  productTitle: string;
  productPrice: string;
  productSku: string;
}

/** Creates the optional starter product published during onboarding. */
export function useCreateOnboardingProduct() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: productsApi.create,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
      toast.success("Product published successfully.");
    },
    onError: (err) => {
      toast.error("Unable to create product.", {
        description: getErrorMessage(err),
      });
    },
  });
}

/** Full state + side-effects for the 3-step onboarding wizard. */
export function useOnboarding() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const regionDisclosure = useDisclosure();
  const storeHydratedRef = useRef(false);

  const form = useForm<OnboardingFormValues>({
    defaultValues: {
      storeName: ADMIN_DEFAULTS.storeName,
      defaultCurrency: DEFAULT_CURRENCY_CODE,
      regionName: "",
      regionCurrency: DEFAULT_CURRENCY_CODE,
      regionCountry: DEFAULT_COUNTRY_CODE,
      productTitle: "",
      productPrice: "",
      productSku: "",
    },
  });

  const storeQuery = useStoreSettings();
  const updateStoreMutation = useUpdateStoreSettings();
  const regionsQuery = useRegionsList();
  const { saveMutation: createRegionMutation } = useRegionMutations();
  const channelsQuery = useSalesChannelsList();
  const createProductMutation = useCreateOnboardingProduct();

  const existingStore = storeQuery.data?.store;
  const regions = regionsQuery.data?.regions ?? [];
  const channels = channelsQuery.data?.sales_channels ?? [];

  useEffect(() => {
    if (existingStore && !storeHydratedRef.current) {
      form.setValue("storeName", existingStore.name || ADMIN_DEFAULTS.storeName);
      form.setValue("defaultCurrency", existingStore.defaultCurrencyCode || DEFAULT_CURRENCY_CODE);
      storeHydratedRef.current = true;
    }
  }, [existingStore, form]);

  const handleRegionCountryChange = (countryCode: string) => {
    form.setValue("regionCountry", countryCode);
    const suggestedCurrency = getSuggestedCurrencyForCountry(countryCode);

    if (suggestedCurrency) {
      form.setValue("regionCurrency", suggestedCurrency);
    }
  };

  const finishOnboarding = async () => {
    try {
      await updateStoreMutation.mutateAsync({
        metadata: {
          ...(existingStore?.metadata ?? {}),
          onboardingCompleted: true,
          onboardingCompletedAt: new Date().toISOString(),
        },
      });
      navigate(ROUTES.home, { replace: true });
    } catch {
      // Handled by mutation onError toast
    }
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    const { storeName, defaultCurrency } = form.getValues();
    const trimmedName = storeName.trim();

    if (!trimmedName) {
      toast.warning("Enter a store name to continue.");
      return;
    }

    const supported = Array.from(
      new Set([
        defaultCurrency,
        ...(existingStore?.supportedCurrencyCodes ?? [...DEFAULT_CURRENCY_CODES]),
      ]),
    );

    try {
      await updateStoreMutation.mutateAsync({
        name: trimmedName,
        defaultCurrencyCode: defaultCurrency,
        supportedCurrencyCodes: supported,
        defaultRegionId: existingStore?.defaultRegionId ?? regions[0]?.id ?? null,
        defaultSalesChannelId:
          existingStore?.defaultSalesChannelId ??
          channels.find((c) => c.isDefault)?.id ??
          channels[0]?.id ??
          null,
        defaultLocationId: existingStore?.defaultLocationId ?? null,
      });
      setStep(1);
    } catch {
      // Handled by mutation onError toast
    }
  };

  const handleCreateRegion = async (e: React.FormEvent) => {
    e.preventDefault();
    const { regionName, regionCurrency, regionCountry } = form.getValues();
    const trimmed = regionName.trim();

    if (!trimmed) {
      toast.warning("Enter a region name to continue.");
      return;
    }

    try {
      await createRegionMutation.mutateAsync({
        payload: {
          name: trimmed,
          currencyCode: regionCurrency,
          taxInclusive: false,
          automaticTaxes: true,
          countries: [toRegionCountryInput(regionCountry)],
        },
      });
      form.setValue("regionName", "");
      regionDisclosure.close();
    } catch {
      // Handled by mutation onError toast
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const { productTitle, productPrice, productSku, defaultCurrency } = form.getValues();
    const title = productTitle.trim();

    if (!title) {
      await finishOnboarding();
      return;
    }

    const rawPrice = productPrice.trim();
    const parsedPrice = rawPrice === "" ? Number.NaN : Number(rawPrice);

    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      toast.warning("Enter a valid product price.");
      return;
    }

    let minorAmount: number;

    try {
      minorAmount = toMinorAmount(parsedPrice, defaultCurrency);
    } catch {
      // The price is too large to store exactly.
      toast.warning("Enter a valid product price.");
      return;
    }

    const defaultChannel = channels.find((c) => c.isDefault) ?? channels[0];

    try {
      await createProductMutation.mutateAsync({
        title,
        subtitle: null,
        description: null,
        thumbnail: null,
        status: "published",
        collectionId: null,
        salesChannelIds: defaultChannel ? [defaultChannel.id] : [],
        variants: [
          {
            title: "Default",
            sku: productSku.trim() || null,
            prices: [{ currencyCode: defaultCurrency, amount: minorAmount }],
          },
        ],
      });
      await finishOnboarding();
    } catch {
      // Handled by mutation onError toast
    }
  };

  const defaultCurrency = form.watch("defaultCurrency");
  const productTitle = form.watch("productTitle");

  const priceUnitHint =
    getCurrencyDecimals(defaultCurrency) === 0
      ? `Whole amount in ${defaultCurrency.toUpperCase()} (e.g. 25000)`
      : `Major amount in ${defaultCurrency.toUpperCase()} (e.g. 29.99)`;

  return {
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
  };
}
