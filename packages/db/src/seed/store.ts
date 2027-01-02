import { generateEntityId } from "../id.js";
import {
  apiKeySalesChannelLink,
  salesChannelStockLocationLink,
  stockLocationFulfillmentSetLink,
} from "../links/core-links.js";
import {
  apiKeys,
  currencies,
  fulfillmentSets,
  productCategories,
  productCollections,
  productTypes,
  regionCountries,
  regions,
  returnReasons,
  salesChannels,
  serviceZones,
  shippingOptions,
  shippingProfiles,
  stockLocations,
  stores,
  taxRates,
  taxRegions,
} from "../schemas/index.js";
import {
  SEED_CATEGORIES,
  SEED_COLLECTIONS,
  SEED_CURRENCIES,
  SEED_LOCATIONS,
  SEED_PRODUCT_TYPES,
  SEED_REGIONS,
  SEED_RETURN_REASONS,
  SEED_SHIPPING_OPTIONS,
} from "./fixtures.js";
import type { SeedContext, SeedDb, SeededRegionSummary } from "./types.js";

export async function seedCurrenciesAndRegions(db: SeedDb): Promise<SeededRegionSummary[]> {
  await db
    .insert(currencies)
    .values([...SEED_CURRENCIES])
    .onConflictDoNothing();

  const existingRegions = await db.select().from(regions);
  if (existingRegions.length >= SEED_REGIONS.length) {
    return existingRegions.slice(0, SEED_REGIONS.length).map((region, regionIndex) => ({
      id: region.id,
      currencyCode: region.currencyCode,
      iso2: SEED_REGIONS[regionIndex]?.iso2 ?? "mm",
    }));
  }

  const existingRegionNames = new Set(existingRegions.map((region) => region.name));
  const seededRegions: SeededRegionSummary[] = existingRegions.map((region) => {
    const matchedSeed = SEED_REGIONS.find(
      (regionSeed) => regionSeed.currencyCode === region.currencyCode,
    );
    return {
      id: region.id,
      currencyCode: region.currencyCode,
      iso2: matchedSeed?.iso2 ?? "mm",
    };
  });

  for (const regionSeed of SEED_REGIONS) {
    if (existingRegionNames.has(regionSeed.name)) {
      continue;
    }

    const regionId = generateEntityId("reg");
    await db.insert(regions).values({
      id: regionId,
      name: regionSeed.name,
      currencyCode: regionSeed.currencyCode,
      taxInclusive: regionSeed.taxInclusive,
      automaticTaxes: true,
      paymentProviderIds: ["manual"],
      fulfillmentProviderIds: ["flat-rate"],
    });
    await db
      .insert(regionCountries)
      .values({
        iso2: regionSeed.iso2,
        iso3: regionSeed.iso3,
        name: regionSeed.countryName,
        displayName: regionSeed.displayName,
        regionId,
      })
      .onConflictDoNothing();

    seededRegions.push({
      id: regionId,
      currencyCode: regionSeed.currencyCode,
      iso2: regionSeed.iso2,
    });
  }

  console.info(`[Seed] Ensured ${seededRegions.length} regions`);
  return seededRegions;
}

export async function seedTaxes(db: SeedDb): Promise<void> {
  const existingTaxRegions = await db.select().from(taxRegions);
  if (existingTaxRegions.length >= SEED_REGIONS.length) {
    return;
  }

  const existingCountryCodes = new Set(
    existingTaxRegions.map((taxRegion) => taxRegion.countryCode.toLowerCase()),
  );

  for (const regionSeed of SEED_REGIONS) {
    if (existingCountryCodes.has(regionSeed.iso2)) {
      continue;
    }

    const taxRegionId = generateEntityId("txreg");
    await db.insert(taxRegions).values({
      id: taxRegionId,
      countryCode: regionSeed.iso2,
      provinceCode: null,
      defaultRate: regionSeed.taxRate,
      isTaxInclusive: regionSeed.taxInclusive,
      providerId: "system",
    });
    await db.insert(taxRates).values({
      id: generateEntityId("txr"),
      taxRegionId,
      name: regionSeed.taxLabel,
      code: `${regionSeed.iso2.toUpperCase()}_STD`,
      rate: regionSeed.taxRate,
      isDefault: true,
      isCombinable: false,
    });
  }

  console.info(`[Seed] Ensured ${SEED_REGIONS.length} tax regions`);
}

export async function seedChannelLocationsAndShipping({
  db,
  linkStore,
}: SeedContext): Promise<{ defaultChannelId: string; locationIds: string[] }> {
  const existingChannels = await db.select().from(salesChannels);
  let defaultChannelId = existingChannels[0]?.id;

  if (!defaultChannelId) {
    defaultChannelId = generateEntityId("sc");
    await db.insert(salesChannels).values({
      id: defaultChannelId,
      name: "Default Storefront",
      description: "Primary storefront sales channel",
      isDisabled: false,
      isDefault: true,
    });
    console.info("[Seed] Created Default Storefront sales channel");
  }

  const existingLocations = await db.select().from(stockLocations);
  const existingLocationNames = new Set(existingLocations.map((location) => location.name));
  const locationIds = existingLocations.map((location) => location.id);

  for (const locationSeed of SEED_LOCATIONS) {
    if (existingLocationNames.has(locationSeed.name)) {
      continue;
    }

    const locationId = generateEntityId("sloc");
    await db.insert(stockLocations).values({
      id: locationId,
      name: locationSeed.name,
      address: {
        address1: locationSeed.address1,
        city: locationSeed.city,
        countryCode: locationSeed.countryCode,
      },
    });
    await linkStore.create(salesChannelStockLocationLink, defaultChannelId, locationId);
    locationIds.push(locationId);
  }

  const existingShippingOptions = await db.select().from(shippingOptions);
  if (existingShippingOptions.length < SEED_SHIPPING_OPTIONS.length) {
    const shippingProfileId = generateEntityId("sp");
    const fulfillmentSetId = generateEntityId("fset");
    const serviceZoneId = generateEntityId("sz");

    await db.insert(shippingProfiles).values({
      id: shippingProfileId,
      name: "Default Shipping Profile",
      type: "default",
    });
    await db.insert(fulfillmentSets).values({
      id: fulfillmentSetId,
      name: "Regional Shipping",
      type: "shipping",
    });

    for (const locationId of locationIds) {
      await linkStore.create(stockLocationFulfillmentSetLink, locationId, fulfillmentSetId);
    }

    await db.insert(serviceZones).values({
      id: serviceZoneId,
      fulfillmentSetId,
      name: "Asia-Pacific & Global",
      geoZones: SEED_REGIONS.map((regionSeed) => ({
        type: "country" as const,
        countryCode: regionSeed.iso2,
      })),
    });

    await db.insert(shippingOptions).values(
      SEED_SHIPPING_OPTIONS.map((shippingOption) => ({
        id: generateEntityId("so"),
        serviceZoneId,
        shippingProfileId,
        providerId: "flat-rate",
        name: shippingOption.name,
        priceType: "flat",
        amount: shippingOption.amount,
        currencyCode: shippingOption.currencyCode,
        isReturn: false,
      })),
    );
    console.info(`[Seed] Seeded ${SEED_SHIPPING_OPTIONS.length} shipping options`);
  }

  return { defaultChannelId, locationIds };
}

export async function seedTaxonomyAndReasons(db: SeedDb): Promise<{
  typeIds: string[];
  collectionIds: string[];
  categoryIds: string[];
}> {
  await db
    .insert(returnReasons)
    .values(SEED_RETURN_REASONS.map((reason) => ({ id: generateEntityId("rr"), ...reason })))
    .onConflictDoNothing();

  await db
    .insert(productTypes)
    .values(SEED_PRODUCT_TYPES.map((value) => ({ id: generateEntityId("ptyp"), value })))
    .onConflictDoNothing();

  await db
    .insert(productCollections)
    .values(SEED_COLLECTIONS.map((collection) => ({ id: generateEntityId("pcol"), ...collection })))
    .onConflictDoNothing();

  await db
    .insert(productCategories)
    .values(
      SEED_CATEGORIES.map((category, rank) => ({
        id: generateEntityId("pcat"),
        name: category.name,
        handle: category.handle,
        rank,
        isActive: true,
        isInternal: false,
      })),
    )
    .onConflictDoNothing();

  const [allProductTypes, allCollections, allCategories] = await Promise.all([
    db.select({ id: productTypes.id }).from(productTypes),
    db.select({ id: productCollections.id }).from(productCollections),
    db.select({ id: productCategories.id }).from(productCategories),
  ]);

  console.info(
    `[Seed] Ensured ${SEED_RETURN_REASONS.length} return reasons, ${allProductTypes.length} product types, ${allCollections.length} collections, ${allCategories.length} categories`,
  );

  return {
    typeIds: allProductTypes.map((productType) => productType.id),
    collectionIds: allCollections.map((collection) => collection.id),
    categoryIds: allCategories.map((category) => category.id),
  };
}

export async function seedStoreAndApiKey(
  { db, linkStore }: SeedContext,
  defaults: { regionId: string; channelId: string; locationId: string },
): Promise<void> {
  const existingStores = await db.select().from(stores).limit(1);
  if (existingStores.length === 0) {
    await db.insert(stores).values({
      id: generateEntityId("store"),
      name: "Zay Commerce",
      defaultCurrencyCode: "mmk",
      supportedCurrencyCodes: SEED_CURRENCIES.map((currency) => currency.code),
      defaultRegionId: defaults.regionId,
      defaultSalesChannelId: defaults.channelId,
      defaultLocationId: defaults.locationId,
    });
    console.info("[Seed] Created Store Settings (Zay Commerce)");
  }

  const existingApiKeys = await db.select().from(apiKeys).limit(1);
  if (existingApiKeys.length === 0) {
    const apiKeyId = generateEntityId("apk");
    await db.insert(apiKeys).values({
      id: apiKeyId,
      title: "Storefront Key",
      type: "publishable",
      token: "pk_dev_storefront_0123456789abcdef",
      redacted: "pk_dev_***cdef",
      createdBy: "seed",
    });
    await linkStore.create(apiKeySalesChannelLink, apiKeyId, defaults.channelId);
    console.info("[Seed] Created Publishable API Key");
  }
}
