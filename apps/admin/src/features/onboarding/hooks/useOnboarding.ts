import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import { useToast } from "@zay/ui";
import {
  DEFAULT_COUNTRY_CODE,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_SUPPORTED_CURRENCY_CODES,
  getCurrencyDecimals,
  getSuggestedCurrencyForCountry,
  toMinorAmount,
  toRegionCountryInput,
} from "@zay/utils";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { productsApi } from "@/features/products/api/products.api";
import {
  useRegionMutations,
  useRegionsList,
  useSalesChannelsList,
  useStoreSettings,
  useUpdateStoreSettings,
} from "@/features/settings/hooks/useSettings";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";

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

  const storeQuery = useStoreSettings();
  const updateStoreMutation = useUpdateStoreSettings();
  const regionsQuery = useRegionsList();
  const { saveMutation: createRegionMutation } = useRegionMutations();
  const channelsQuery = useSalesChannelsList();

  const existingStore = storeQuery.data?.store;
  const regions = regionsQuery.data?.regions ?? [];
  const channels = channelsQuery.data?.sales_channels ?? [];

  // Step 1 — Store Identity
  const [storeName, setStoreName] = useState<string>(ADMIN_DEFAULTS.storeName);
  const [defaultCurrency, setDefaultCurrency] = useState<string>(DEFAULT_CURRENCY_CODE);
  const [storeHydrated, setStoreHydrated] = useState(false);

  useEffect(() => {
    if (existingStore && !storeHydrated) {
      setStoreName(existingStore.name || ADMIN_DEFAULTS.storeName);
      setDefaultCurrency(existingStore.defaultCurrencyCode || DEFAULT_CURRENCY_CODE);
      setStoreHydrated(true);
    }
  }, [existingStore, storeHydrated]);

  // Step 2 — Optional New Region
  const [addingRegion, setAddingRegion] = useState(false);
  const [regionName, setRegionName] = useState("");
  const [regionCurrency, setRegionCurrency] = useState<string>(DEFAULT_CURRENCY_CODE);
  const [regionCountry, setRegionCountry] = useState<string>(DEFAULT_COUNTRY_CODE);

  function handleRegionCountryChange(countryCode: string) {
    setRegionCountry(countryCode);
    const suggestedCurrency = getSuggestedCurrencyForCountry(countryCode);

    if (suggestedCurrency) {
      setRegionCurrency(suggestedCurrency);
    }
  }

  // Step 3 — Optional Starter Product
  const [productTitle, setProductTitle] = useState("");
  const [productPrice, setProductPrice] = useState("");
  const [productSku, setProductSku] = useState("");

  const createProductMutation = useCreateOnboardingProduct();

  async function finishOnboarding() {
    try {
      await updateStoreMutation.mutateAsync({
        metadata: {
          ...(existingStore?.metadata ?? {}),
          onboardingCompleted: true,
          onboardingCompletedAt: new Date().toISOString(),
        },
      });
      navigate("/", { replace: true });
    } catch {
      // Handled by mutation onError toast
    }
  }

  async function handleSaveStore(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = storeName.trim();

    if (!trimmedName) {
      toast.warning("Enter a store name to continue.");
      return;
    }

    const supported = Array.from(
      new Set([
        defaultCurrency,
        ...(existingStore?.supportedCurrencyCodes ?? [...DEFAULT_SUPPORTED_CURRENCY_CODES]),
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
  }

  async function handleCreateRegion(e: React.FormEvent) {
    e.preventDefault();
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
      setRegionName("");
      setAddingRegion(false);
    } catch {
      // Handled by mutation onError toast
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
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

    const minorAmount = toMinorAmount(parsedPrice, defaultCurrency);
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
  }

  const priceUnitHint =
    getCurrencyDecimals(defaultCurrency) === 0
      ? `Whole amount in ${defaultCurrency.toUpperCase()} (e.g. 25000)`
      : `Major amount in ${defaultCurrency.toUpperCase()} (e.g. 29.99)`;

  return {
    step,
    setStep,
    regions,
    updateStoreMutation,
    createRegionMutation,
    createProductMutation,
    storeName,
    setStoreName,
    defaultCurrency,
    setDefaultCurrency,
    addingRegion,
    setAddingRegion,
    regionName,
    setRegionName,
    regionCurrency,
    setRegionCurrency,
    regionCountry,
    setRegionCountry,
    handleRegionCountryChange,
    productTitle,
    setProductTitle,
    productPrice,
    setProductPrice,
    productSku,
    setProductSku,
    finishOnboarding,
    handleSaveStore,
    handleCreateRegion,
    handleCreateProduct,
    priceUnitHint,
  };
}
