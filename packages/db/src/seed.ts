import { loadEnv } from "@zay/config";
import type { CheckoutAddressDTO, DraftOrderItemDTO } from "@zay/types";
import { createDbClient, type ZayDbClient } from "./client.js";
import { generateEntityId } from "./id.js";
import {
  apiKeySalesChannelLink,
  productSalesChannelLink,
  salesChannelStockLocationLink,
  stockLocationFulfillmentSetLink,
  variantInventoryItemLink,
  variantPriceSetLink,
} from "./links/core-links.js";
import { PostgresLinkStore } from "./links/postgres-link-store.js";
import {
  allCoreTables,
  apiKeys,
  currencies,
  customerAddresses,
  customerGroupCustomers,
  customerGroups,
  customers,
  draftOrders,
  fulfillmentSets,
  inventoryItems,
  inventoryLevels,
  orderEvents,
  orderItems,
  orders,
  priceLists,
  priceSets,
  prices,
  productCategories,
  productCategoryProducts,
  productCollections,
  productOptions,
  products,
  productTypes,
  productVariants,
  promotions,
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
} from "./schemas/index.js";

type Db = ZayDbClient<typeof allCoreTables>["db"];

const SEED_CURRENCIES = [
  { code: "mmk", symbol: "MMK", symbolNative: "Ks", name: "Myanmar Kyat", decimalDigits: 0 },
  { code: "thb", symbol: "THB", symbolNative: "฿", name: "Thai Baht", decimalDigits: 2 },
  { code: "sgd", symbol: "SGD", symbolNative: "S$", name: "Singapore Dollar", decimalDigits: 2 },
  { code: "jpy", symbol: "JPY", symbolNative: "¥", name: "Japanese Yen", decimalDigits: 0 },
  { code: "usd", symbol: "$", symbolNative: "$", name: "US Dollar", decimalDigits: 2 },
] as const;

const SEED_REGIONS = [
  {
    name: "Myanmar (MMK)",
    currencyCode: "mmk",
    taxInclusive: true,
    iso2: "mm",
    iso3: "mmr",
    countryName: "MYANMAR",
    displayName: "Myanmar",
    taxRate: 5,
    taxLabel: "Myanmar Commercial Tax",
  },
  {
    name: "Thailand (THB)",
    currencyCode: "thb",
    taxInclusive: true,
    iso2: "th",
    iso3: "tha",
    countryName: "THAILAND",
    displayName: "Thailand",
    taxRate: 7,
    taxLabel: "Thailand VAT",
  },
  {
    name: "Singapore (SGD)",
    currencyCode: "sgd",
    taxInclusive: true,
    iso2: "sg",
    iso3: "sgp",
    countryName: "SINGAPORE",
    displayName: "Singapore",
    taxRate: 9,
    taxLabel: "Singapore GST",
  },
  {
    name: "Japan (JPY)",
    currencyCode: "jpy",
    taxInclusive: true,
    iso2: "jp",
    iso3: "jpn",
    countryName: "JAPAN",
    displayName: "Japan",
    taxRate: 10,
    taxLabel: "Japan Consumption Tax",
  },
  {
    name: "United States (USD)",
    currencyCode: "usd",
    taxInclusive: false,
    iso2: "us",
    iso3: "usa",
    countryName: "UNITED STATES",
    displayName: "United States",
    taxRate: 8,
    taxLabel: "US Sales Tax",
  },
] as const;

const SEED_LOCATIONS = [
  {
    name: "Yangon Main Warehouse",
    address1: "100 Kabar Aye Pagoda Rd",
    city: "Yangon",
    countryCode: "mm",
  },
  { name: "Mandalay North Hub", address1: "45 78th Street", city: "Mandalay", countryCode: "mm" },
  {
    name: "Bangkok Fulfillment Center",
    address1: "88 Sukhumvit Rd",
    city: "Bangkok",
    countryCode: "th",
  },
  {
    name: "Singapore Regional Hub",
    address1: "12 Tuas South Ave",
    city: "Singapore",
    countryCode: "sg",
  },
  {
    name: "Los Angeles US Warehouse",
    address1: "720 S Alameda St",
    city: "Los Angeles",
    countryCode: "us",
  },
] as const;

const SEED_SHIPPING_OPTIONS = [
  { name: "Standard Delivery", amount: 3000, currencyCode: "mmk" },
  { name: "Express Courier", amount: 7500, currencyCode: "mmk" },
  { name: "Same-Day Yangon", amount: 12000, currencyCode: "mmk" },
  { name: "Regional Economy", amount: 1500, currencyCode: "usd" },
  { name: "In-Store Pickup", amount: 0, currencyCode: "mmk" },
] as const;

const SEED_RETURN_REASONS = [
  { value: "wrong_size", label: "Wrong Size", description: "Item does not fit as expected" },
  {
    value: "damaged_item",
    label: "Damaged on Arrival",
    description: "Product arrived damaged or broken",
  },
  {
    value: "defective",
    label: "Defective Product",
    description: "Manufacturing defect discovered after opening",
  },
  {
    value: "wrong_item",
    label: "Wrong Item Sent",
    description: "Received a different item than ordered",
  },
  {
    value: "not_as_described",
    label: "Not as Described",
    description: "Item differs from product listing",
  },
  {
    value: "changed_mind",
    label: "Changed Mind",
    description: "Customer no longer wants the item",
  },
  {
    value: "late_delivery",
    label: "Arrived Too Late",
    description: "Order missed the required delivery date",
  },
  {
    value: "missing_parts",
    label: "Missing Parts",
    description: "Accessories or components missing from box",
  },
  {
    value: "better_price",
    label: "Found Better Price",
    description: "Customer found a lower price elsewhere",
  },
  {
    value: "duplicate_order",
    label: "Duplicate Order",
    description: "Order was placed twice by mistake",
  },
] as const;

const SEED_PRODUCT_TYPES = [
  "Apparel",
  "Footwear",
  "Bags",
  "Accessories",
  "Electronics",
  "Home Living",
  "Kitchen",
  "Beauty",
  "Stationery",
  "Outdoor",
] as const;

const SEED_COLLECTIONS = [
  { title: "Essentials", handle: "essentials" },
  { title: "Summer Drop", handle: "summer-drop" },
  { title: "Monsoon Edit", handle: "monsoon-edit" },
  { title: "Minimal Studio", handle: "minimal-studio" },
  { title: "Everyday Carry", handle: "everyday-carry" },
  { title: "Work From Home", handle: "work-from-home" },
  { title: "Weekend Travel", handle: "weekend-travel" },
  { title: "Gift Guide", handle: "gift-guide" },
  { title: "Limited Craft", handle: "limited-craft" },
  { title: "Best Sellers", handle: "best-sellers" },
] as const;

const SEED_CATEGORIES = [
  { name: "T-Shirts & Tops", handle: "t-shirts-tops" },
  { name: "Outerwear", handle: "outerwear" },
  { name: "Trousers & Shorts", handle: "trousers-shorts" },
  { name: "Sneakers & Shoes", handle: "sneakers-shoes" },
  { name: "Tote & Backpacks", handle: "tote-backpacks" },
  { name: "Watches & Eyewear", handle: "watches-eyewear" },
  { name: "Audio & Tech", handle: "audio-tech" },
  { name: "Desk & Workspace", handle: "desk-workspace" },
  { name: "Drinkware", handle: "drinkware" },
  { name: "Travel Gear", handle: "travel-gear" },
] as const;

const SEED_CUSTOMER_GROUPS = ["VIP", "Wholesale", "Early Access", "Loyalty", "Corporate"] as const;

const SEED_CUSTOMERS = [
  {
    firstName: "Aung",
    lastName: "Kyaw",
    email: "aung.kyaw@example.com",
    city: "Yangon",
    countryCode: "mm",
  },
  {
    firstName: "Su",
    lastName: "Myat",
    email: "su.myat@example.com",
    city: "Mandalay",
    countryCode: "mm",
  },
  {
    firstName: "Min",
    lastName: "Thant",
    email: "min.thant@example.com",
    city: "Yangon",
    countryCode: "mm",
  },
  {
    firstName: "May",
    lastName: "Thu",
    email: "may.thu@example.com",
    city: "Naypyidaw",
    countryCode: "mm",
  },
  {
    firstName: "Somchai",
    lastName: "Prasert",
    email: "somchai.p@example.com",
    city: "Bangkok",
    countryCode: "th",
  },
  {
    firstName: "Nattapong",
    lastName: "Srisai",
    email: "nattapong.s@example.com",
    city: "Chiang Mai",
    countryCode: "th",
  },
  {
    firstName: "Wei",
    lastName: "Tan",
    email: "wei.tan@example.com",
    city: "Singapore",
    countryCode: "sg",
  },
  {
    firstName: "Haruto",
    lastName: "Sato",
    email: "haruto.sato@example.com",
    city: "Tokyo",
    countryCode: "jp",
  },
  {
    firstName: "Elena",
    lastName: "Vance",
    email: "elena.vance@example.com",
    city: "San Francisco",
    countryCode: "us",
  },
  {
    firstName: "Marcus",
    lastName: "Chen",
    email: "marcus.chen@example.com",
    city: "New York",
    countryCode: "us",
  },
] as const;

const PRODUCT_ADJECTIVES = [
  "Essential",
  "Studio",
  "Heritage",
  "Classic",
  "Urban",
  "Craft",
  "Modern",
  "Travel",
  "Organic",
  "Signature",
] as const;

const PRODUCT_NOUNS = [
  "Cotton Tee",
  "Canvas Tote",
  "Linen Shirt",
  "Everyday Backpack",
  "Ceramic Mug",
  "Insulated Bottle",
  "Desk Mat",
  "Running Sneaker",
  "Merino Hoodie",
  "Leather Cardholder",
] as const;

const VARIANT_EDITIONS = [
  "Black / M",
  "Natural / OS",
  "Olive / L",
  "Navy / S",
  "Sand / M",
] as const;

interface SeededProductSummary {
  productId: string;
  variantId: string;
  priceSetId: string;
  title: string;
  variantTitle: string;
  sku: string;
  pricesByCurrency: Record<string, number>;
}

interface SeededCustomerSummary {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  city: string;
  countryCode: string;
}

interface SeededRegionSummary {
  id: string;
  currencyCode: string;
  iso2: string;
}

async function seedCurrenciesAndRegions(db: Db): Promise<SeededRegionSummary[]> {
  for (const cur of SEED_CURRENCIES) {
    await db.insert(currencies).values(cur).onConflictDoNothing();
  }

  const existing = await db.select().from(regions);

  if (existing.length >= SEED_REGIONS.length) {
    return existing.slice(0, SEED_REGIONS.length).map((r, i) => ({
      id: r.id,
      currencyCode: r.currencyCode,
      iso2: SEED_REGIONS[i]?.iso2 ?? "mm",
    }));
  }

  const existingNames = new Set(existing.map((r) => r.name));
  const result: SeededRegionSummary[] = existing.map((r) => {
    const match = SEED_REGIONS.find((s) => s.currencyCode === r.currencyCode);
    return { id: r.id, currencyCode: r.currencyCode, iso2: match?.iso2 ?? "mm" };
  });

  for (const def of SEED_REGIONS) {
    if (existingNames.has(def.name)) {
      continue;
    }

    const regionId = generateEntityId("reg");
    await db.insert(regions).values({
      id: regionId,
      name: def.name,
      currencyCode: def.currencyCode,
      taxInclusive: def.taxInclusive,
      automaticTaxes: true,
      paymentProviderIds: ["manual"],
      fulfillmentProviderIds: ["flat-rate"],
    });
    await db
      .insert(regionCountries)
      .values({
        iso2: def.iso2,
        iso3: def.iso3,
        name: def.countryName,
        displayName: def.displayName,
        regionId,
      })
      .onConflictDoNothing();

    result.push({ id: regionId, currencyCode: def.currencyCode, iso2: def.iso2 });
  }

  console.info(`[Seed] Ensured ${result.length} regions`);
  return result;
}

async function seedTaxes(db: Db): Promise<void> {
  const existing = await db.select().from(taxRegions);

  if (existing.length >= SEED_REGIONS.length) {
    return;
  }

  const existingCodes = new Set(existing.map((r) => r.countryCode.toLowerCase()));

  for (const def of SEED_REGIONS) {
    if (existingCodes.has(def.iso2)) {
      continue;
    }

    const taxRegionId = generateEntityId("txreg");
    await db.insert(taxRegions).values({
      id: taxRegionId,
      countryCode: def.iso2,
      provinceCode: null,
      defaultRate: def.taxRate,
      isTaxInclusive: def.taxInclusive,
      providerId: "system",
    });
    await db.insert(taxRates).values({
      id: generateEntityId("txr"),
      taxRegionId,
      name: def.taxLabel,
      code: `${def.iso2.toUpperCase()}_STD`,
      rate: def.taxRate,
      isDefault: true,
      isCombinable: false,
    });
  }

  console.info(`[Seed] Ensured ${SEED_REGIONS.length} tax regions`);
}

async function seedChannelLocationsAndShipping(
  db: Db,
  linkStore: PostgresLinkStore,
): Promise<{ defaultChannelId: string; locationIds: string[] }> {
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

  const existingLocs = await db.select().from(stockLocations);
  const existingLocNames = new Set(existingLocs.map((l) => l.name));
  const locationIds = existingLocs.map((l) => l.id);

  for (const loc of SEED_LOCATIONS) {
    if (existingLocNames.has(loc.name)) {
      continue;
    }

    const locId = generateEntityId("sloc");
    await db.insert(stockLocations).values({
      id: locId,
      name: loc.name,
      address: { address1: loc.address1, city: loc.city, countryCode: loc.countryCode },
    });
    await linkStore.create(salesChannelStockLocationLink, defaultChannelId, locId);
    locationIds.push(locId);
  }

  const existingOptions = await db.select().from(shippingOptions);

  if (existingOptions.length < SEED_SHIPPING_OPTIONS.length) {
    const profileId = generateEntityId("sp");
    const fsetId = generateEntityId("fset");
    const zoneId = generateEntityId("sz");

    await db.insert(shippingProfiles).values({
      id: profileId,
      name: "Default Shipping Profile",
      type: "default",
    });
    await db.insert(fulfillmentSets).values({
      id: fsetId,
      name: "Regional Shipping",
      type: "shipping",
    });

    for (const locId of locationIds) {
      await linkStore.create(stockLocationFulfillmentSetLink, locId, fsetId);
    }

    await db.insert(serviceZones).values({
      id: zoneId,
      fulfillmentSetId: fsetId,
      name: "Asia-Pacific & Global",
      geoZones: SEED_REGIONS.map((r) => ({ type: "country" as const, countryCode: r.iso2 })),
    });

    await db.insert(shippingOptions).values(
      SEED_SHIPPING_OPTIONS.map((opt) => ({
        id: generateEntityId("so"),
        serviceZoneId: zoneId,
        shippingProfileId: profileId,
        providerId: "flat-rate",
        name: opt.name,
        priceType: "flat",
        amount: opt.amount,
        currencyCode: opt.currencyCode,
        isReturn: false,
      })),
    );
    console.info(`[Seed] Seeded ${SEED_SHIPPING_OPTIONS.length} shipping options`);
  }

  return { defaultChannelId, locationIds };
}

async function seedTaxonomyAndReasons(db: Db): Promise<{
  typeIds: string[];
  collectionIds: string[];
  categoryIds: string[];
}> {
  for (const r of SEED_RETURN_REASONS) {
    await db
      .insert(returnReasons)
      .values({ id: generateEntityId("rr"), ...r })
      .onConflictDoNothing();
  }

  for (const val of SEED_PRODUCT_TYPES) {
    await db
      .insert(productTypes)
      .values({ id: generateEntityId("ptyp"), value: val })
      .onConflictDoNothing();
  }

  for (const col of SEED_COLLECTIONS) {
    await db
      .insert(productCollections)
      .values({ id: generateEntityId("pcol"), ...col })
      .onConflictDoNothing();
  }

  for (let i = 0; i < SEED_CATEGORIES.length; i++) {
    const cat = SEED_CATEGORIES[i]!;
    await db
      .insert(productCategories)
      .values({
        id: generateEntityId("pcat"),
        name: cat.name,
        handle: cat.handle,
        rank: i,
        isActive: true,
        isInternal: false,
      })
      .onConflictDoNothing();
  }

  const [allTypes, allCollections, allCategories] = await Promise.all([
    db.select({ id: productTypes.id }).from(productTypes),
    db.select({ id: productCollections.id }).from(productCollections),
    db.select({ id: productCategories.id }).from(productCategories),
  ]);

  console.info(
    `[Seed] Ensured 10 return reasons, ${allTypes.length} product types, ${allCollections.length} collections, ${allCategories.length} categories`,
  );

  return {
    typeIds: allTypes.map((t) => t.id),
    collectionIds: allCollections.map((c) => c.id),
    categoryIds: allCategories.map((c) => c.id),
  };
}

async function seedStoreAndApiKey(
  db: Db,
  linkStore: PostgresLinkStore,
  defaultRegionId: string,
  defaultChannelId: string,
  defaultLocationId: string,
): Promise<void> {
  const existingStores = await db.select().from(stores).limit(1);

  if (existingStores.length === 0) {
    await db.insert(stores).values({
      id: generateEntityId("store"),
      name: "Zay Commerce",
      defaultCurrencyCode: "mmk",
      supportedCurrencyCodes: SEED_CURRENCIES.map((c) => c.code),
      defaultRegionId,
      defaultSalesChannelId: defaultChannelId,
      defaultLocationId,
    });
    console.info("[Seed] Created Store Settings (Zay Commerce)");
  }

  const existingKeys = await db.select().from(apiKeys).limit(1);

  if (existingKeys.length === 0) {
    const keyId = generateEntityId("apk");
    await db.insert(apiKeys).values({
      id: keyId,
      title: "Storefront Key",
      type: "publishable",
      token: "pk_dev_storefront_0123456789abcdef",
      redacted: "pk_dev_***cdef",
      createdBy: "seed",
    });
    await linkStore.create(apiKeySalesChannelLink, keyId, defaultChannelId);
    console.info("[Seed] Created Publishable API Key");
  }
}

async function seedCustomersAndGroups(db: Db): Promise<SeededCustomerSummary[]> {
  for (const name of SEED_CUSTOMER_GROUPS) {
    await db
      .insert(customerGroups)
      .values({ id: generateEntityId("cusgroup"), name })
      .onConflictDoNothing();
  }

  const allGroups = await db.select().from(customerGroups);
  const existingCustomers = await db.select().from(customers);

  if (existingCustomers.length >= SEED_CUSTOMERS.length) {
    return existingCustomers.slice(0, SEED_CUSTOMERS.length).map((c, i) => ({
      id: c.id,
      email: c.email,
      firstName: c.firstName ?? "Customer",
      lastName: c.lastName ?? `${i + 1}`,
      city: SEED_CUSTOMERS[i]?.city ?? "Yangon",
      countryCode: SEED_CUSTOMERS[i]?.countryCode ?? "mm",
    }));
  }

  const existingEmails = new Set(existingCustomers.map((c) => c.email));
  const result: SeededCustomerSummary[] = [];

  for (let i = 0; i < SEED_CUSTOMERS.length; i++) {
    const spec = SEED_CUSTOMERS[i]!;

    if (existingEmails.has(spec.email)) {
      const found = existingCustomers.find((c) => c.email === spec.email)!;
      result.push({
        id: found.id,
        email: found.email,
        firstName: found.firstName ?? spec.firstName,
        lastName: found.lastName ?? spec.lastName,
        city: spec.city,
        countryCode: spec.countryCode,
      });
      continue;
    }

    const customerId = generateEntityId("cus");
    await db.insert(customers).values({
      id: customerId,
      email: spec.email,
      firstName: spec.firstName,
      lastName: spec.lastName,
      phone: `+959${String(10000000 + i * 111111).slice(0, 8)}`,
      hasAccount: i % 2 === 0,
    });
    await db.insert(customerAddresses).values({
      id: generateEntityId("caddr"),
      customerId,
      addressName: "Home",
      isDefaultShipping: true,
      isDefaultBilling: true,
      firstName: spec.firstName,
      lastName: spec.lastName,
      address1: `${10 + i * 5} Merchant Road`,
      city: spec.city,
      countryCode: spec.countryCode,
      postalCode: `11${100 + i}`,
    });

    const group = allGroups[i % allGroups.length];

    if (group) {
      await db
        .insert(customerGroupCustomers)
        .values({ customerId, customerGroupId: group.id })
        .onConflictDoNothing();
    }

    result.push({ id: customerId, ...spec });
  }

  console.info(`[Seed] Ensured ${allGroups.length} customer groups & ${result.length} customers`);
  return result;
}

async function seedProductsAndInventory(
  db: Db,
  linkStore: PostgresLinkStore,
  deps: {
    defaultChannelId: string;
    locationIds: string[];
    typeIds: string[];
    collectionIds: string[];
    categoryIds: string[];
  },
): Promise<SeededProductSummary[]> {
  const existingProducts = await db.select().from(products);

  if (existingProducts.length >= 100) {
    const existingVars = await db.select().from(productVariants);
    const varByProd = new Map(existingVars.map((v) => [v.productId, v]));

    return existingProducts.slice(0, 100).map((p, i) => {
      const v = varByProd.get(p.id);
      const baseUsd = 1500 + (i % 20) * 500;
      return {
        productId: p.id,
        variantId: v?.id ?? generateEntityId("var"),
        priceSetId: "",
        title: p.title,
        variantTitle: v?.title ?? "Standard",
        sku: v?.sku ?? `SKU-${i + 1}`,
        pricesByCurrency: buildCurrencyPrices(baseUsd),
      };
    });
  }

  const existingHandles = new Set(existingProducts.map((p) => p.handle));
  const summaries: SeededProductSummary[] = [];

  for (let i = 0; i < 100; i++) {
    const adj = PRODUCT_ADJECTIVES[Math.floor(i / 10) % PRODUCT_ADJECTIVES.length]!;
    const noun = PRODUCT_NOUNS[i % PRODUCT_NOUNS.length]!;
    const num = String(i + 1).padStart(3, "0");
    const handle = `${adj.toLowerCase()}-${noun.toLowerCase().replace(/\s+/g, "-")}-${num}`;

    if (existingHandles.has(handle)) {
      continue;
    }

    const title = `${adj} ${noun} #${num}`;
    const variantTitle = VARIANT_EDITIONS[i % VARIANT_EDITIONS.length]!;
    const sku = `ZAY-${num}`;
    const baseUsd = 1500 + (i % 20) * 500;
    const pricesByCurrency = buildCurrencyPrices(baseUsd);

    const productId = generateEntityId("prod");
    const variantId = generateEntityId("var");
    const priceSetId = generateEntityId("pset");
    const invId = generateEntityId("iitem");

    await db.insert(products).values({
      id: productId,
      title,
      subtitle: `${adj} collection edition`,
      handle,
      description: `Clean-room seeded ${title.toLowerCase()} for ZayJS catalog testing.`,
      status: "published",
      collectionId: deps.collectionIds[i % deps.collectionIds.length] ?? null,
      typeId: deps.typeIds[i % deps.typeIds.length] ?? null,
    });

    await db.insert(productOptions).values({
      id: generateEntityId("opt"),
      productId,
      title: "Edition",
      values: [variantTitle],
    });

    await db.insert(productVariants).values({
      id: variantId,
      productId,
      title: variantTitle,
      sku,
      options: { Edition: variantTitle },
      manageInventory: true,
      allowBackorder: false,
      variantRank: 0,
    });

    const categoryId = deps.categoryIds[i % deps.categoryIds.length];

    if (categoryId) {
      await db
        .insert(productCategoryProducts)
        .values({ productId, productCategoryId: categoryId })
        .onConflictDoNothing();
    }

    await db.insert(priceSets).values({ id: priceSetId });
    await db.insert(prices).values(
      Object.entries(pricesByCurrency).map(([currencyCode, amount]) => ({
        id: generateEntityId("price"),
        priceSetId,
        currencyCode,
        amount,
      })),
    );

    await db.insert(inventoryItems).values({
      id: invId,
      sku,
      title: `${title} (${variantTitle})`,
      requiresShipping: true,
    });
    await db.insert(inventoryLevels).values(
      deps.locationIds.map((locationId, locIdx) => ({
        id: generateEntityId("ilev"),
        inventoryItemId: invId,
        locationId,
        stockedQuantity: 40 + ((i + locIdx * 7) % 60),
        reservedQuantity: 0,
        incomingQuantity: locIdx === 0 ? 10 : 0,
      })),
    );

    await linkStore.create(productSalesChannelLink, productId, deps.defaultChannelId);
    await linkStore.create(variantPriceSetLink, variantId, priceSetId);
    await linkStore.create(variantInventoryItemLink, variantId, invId);

    summaries.push({
      productId,
      variantId,
      priceSetId,
      title,
      variantTitle,
      sku,
      pricesByCurrency,
    });
  }

  console.info(`[Seed] Seeded ${summaries.length} products & ${summaries.length} inventory items`);
  return summaries;
}

function buildCurrencyPrices(usdCents: number): Record<string, number> {
  return {
    usd: usdCents,
    mmk: Math.round((usdCents / 100) * 3500),
    thb: Math.round(usdCents * 35),
    sgd: Math.round(usdCents * 1.35),
    jpy: Math.round((usdCents / 100) * 150),
  };
}

async function seedPriceListAndPromotion(
  db: Db,
  seededProducts: SeededProductSummary[],
): Promise<void> {
  const existingPriceLists = await db.select().from(priceLists).limit(1);

  if (existingPriceLists.length === 0) {
    const priceListId = generateEntityId("plist");
    await db.insert(priceLists).values({
      id: priceListId,
      title: "Seasonal Launch Sale",
      description: "15% off launch pricing across featured catalog items",
      type: "sale",
      status: "active",
    });

    const featured = seededProducts.filter((p) => p.priceSetId).slice(0, 10);

    if (featured.length > 0) {
      await db.insert(prices).values(
        featured.map((p) => ({
          id: generateEntityId("price"),
          priceSetId: p.priceSetId,
          priceListId,
          currencyCode: "mmk",
          amount: Math.round((p.pricesByCurrency.mmk ?? 35000) * 0.85),
        })),
      );
    }

    console.info("[Seed] Created 1 Price List (Seasonal Launch Sale)");
  }

  await db
    .insert(promotions)
    .values({
      id: generateEntityId("promo"),
      code: "WELCOME10",
      type: "standard",
      valueType: "percentage",
      value: 10,
      status: "active",
    })
    .onConflictDoNothing();
}

function resolveSeedOrderStatuses(index: number): {
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  fulfilledRatio: number;
} {
  const bucket = index % 20;

  if (bucket < 13) {
    return {
      status: "completed",
      paymentStatus: "captured",
      fulfillmentStatus: "delivered",
      fulfilledRatio: 1,
    };
  }

  if (bucket < 18) {
    return {
      status: "pending",
      paymentStatus: "authorized",
      fulfillmentStatus: "not_fulfilled",
      fulfilledRatio: 0,
    };
  }

  return {
    status: "canceled",
    paymentStatus: "canceled",
    fulfillmentStatus: "canceled",
    fulfilledRatio: 0,
  };
}

interface OrderSeedDeps {
  defaultChannelId: string;
  regions: SeededRegionSummary[];
  customers: SeededCustomerSummary[];
  products: SeededProductSummary[];
}

async function insertInChunks<T>(
  rows: T[],
  insertFn: (chunk: T[]) => Promise<unknown>,
): Promise<void> {
  const CHUNK = 100;

  for (let i = 0; i < rows.length; i += CHUNK) {
    await insertFn(rows.slice(i, i + CHUNK));
  }
}

async function seedOrders(db: Db, deps: OrderSeedDeps): Promise<void> {
  const existingOrders = await db.select({ id: orders.id }).from(orders);

  if (existingOrders.length >= 500) {
    return;
  }

  const toCreate = 500 - existingOrders.length;
  const nowMs = Date.now();
  const orderRows: Array<typeof orders.$inferInsert> = [];
  const itemRows: Array<typeof orderItems.$inferInsert> = [];
  const eventRows: Array<typeof orderEvents.$inferInsert> = [];

  for (let i = 0; i < toCreate; i++) {
    const orderId = generateEntityId("ord");
    const region = deps.regions[i % deps.regions.length]!;
    const customer = deps.customers[i % deps.customers.length]!;
    const statuses = resolveSeedOrderStatuses(i);
    const itemCount = (i % 3) + 1;
    const createdAt = new Date(nowMs - (toCreate - i) * 4 * 60 * 60 * 1000);

    let subtotal = 0;

    for (let j = 0; j < itemCount; j++) {
      const prod = deps.products[(i * 3 + j) % deps.products.length]!;
      const unitPrice = prod.pricesByCurrency[region.currencyCode] ?? 5000;
      const quantity = (j % 2) + 1;
      const lineSubtotal = unitPrice * quantity;
      subtotal += lineSubtotal;

      itemRows.push({
        id: generateEntityId("oi"),
        orderId,
        productId: prod.productId,
        variantId: prod.variantId,
        title: prod.title,
        variantTitle: prod.variantTitle,
        sku: prod.sku,
        unitPrice,
        quantity,
        fulfilledQuantity: statuses.fulfilledRatio === 1 ? quantity : 0,
        returnedQuantity: 0,
        subtotal: lineSubtotal,
      });
    }

    const discountTotal = i % 5 === 0 ? Math.round(subtotal * 0.1) : 0;
    const shippingTotal = region.currencyCode === "mmk" ? 3000 : 500;
    const taxTotal = Math.round((subtotal - discountTotal) * 0.05);
    const total = subtotal - discountTotal + shippingTotal + taxTotal;

    const shippingAddress: CheckoutAddressDTO = {
      firstName: customer.firstName,
      lastName: customer.lastName,
      address1: `${20 + (i % 80)} Commerce Ave`,
      city: customer.city,
      countryCode: customer.countryCode,
      postalCode: `11${100 + (i % 90)}`,
    };

    orderRows.push({
      id: orderId,
      status: statuses.status,
      paymentStatus: statuses.paymentStatus,
      fulfillmentStatus: statuses.fulfillmentStatus,
      regionId: region.id,
      salesChannelId: deps.defaultChannelId,
      customerId: customer.id,
      email: customer.email,
      currencyCode: region.currencyCode,
      subtotal,
      discountTotal,
      shippingTotal,
      taxTotal,
      total,
      shippingAddress,
      billingAddress: shippingAddress,
      createdAt,
      updatedAt: createdAt,
    });

    eventRows.push({
      id: generateEntityId("oevt"),
      orderId,
      type: "order.placed",
      actor: customer.email,
      message: "Order placed",
      createdAt,
    });
  }

  await insertInChunks(orderRows, (chunk) => db.insert(orders).values(chunk));
  await insertInChunks(itemRows, (chunk) => db.insert(orderItems).values(chunk));
  await insertInChunks(eventRows, (chunk) => db.insert(orderEvents).values(chunk));
  console.info(`[Seed] Seeded ${orderRows.length} orders (${itemRows.length} line items)`);
}

async function seedDraftOrders(db: Db, deps: OrderSeedDeps): Promise<void> {
  const existingDrafts = await db.select({ id: draftOrders.id }).from(draftOrders);

  if (existingDrafts.length >= 10) {
    return;
  }

  const toCreate = 10 - existingDrafts.length;
  const draftRows: Array<typeof draftOrders.$inferInsert> = [];

  for (let i = 0; i < toCreate; i++) {
    const region = deps.regions[i % deps.regions.length]!;
    const customer = deps.customers[i % deps.customers.length]!;
    const prod = deps.products[(i * 7) % deps.products.length]!;
    const unitPrice = prod.pricesByCurrency[region.currencyCode] ?? 5000;
    const quantity = (i % 3) + 1;
    const subtotal = unitPrice * quantity;
    const shippingTotal = region.currencyCode === "mmk" ? 3000 : 500;
    const taxTotal = Math.round(subtotal * 0.05);

    const items: DraftOrderItemDTO[] = [
      {
        id: generateEntityId("doi"),
        productId: prod.productId,
        variantId: prod.variantId,
        title: prod.title,
        variantTitle: prod.variantTitle,
        sku: prod.sku,
        unitPrice,
        quantity,
        subtotal,
      },
    ];

    draftRows.push({
      id: generateEntityId("dord"),
      status: "open",
      regionId: region.id,
      salesChannelId: deps.defaultChannelId,
      customerId: customer.id,
      email: customer.email,
      currencyCode: region.currencyCode,
      items,
      shippingAddress: {
        firstName: customer.firstName,
        lastName: customer.lastName,
        address1: `${50 + i} Studio St`,
        city: customer.city,
        countryCode: customer.countryCode,
      },
      shippingTotal,
      subtotal,
      taxTotal,
      total: subtotal + shippingTotal + taxTotal,
      note: `Seeded draft order #${i + 1}`,
    });
  }

  await db.insert(draftOrders).values(draftRows);
  console.info(`[Seed] Seeded ${draftRows.length} draft orders`);
}

async function seedOrdersAndDrafts(db: Db, deps: OrderSeedDeps): Promise<void> {
  if (deps.products.length === 0 || deps.regions.length === 0 || deps.customers.length === 0) {
    return;
  }

  await seedOrders(db, deps);
  await seedDraftOrders(db, deps);
}

/**
 * Non-destructive, idempotent development seed for `zay_dev`.
 * Safe to run multiple times without duplicating or overwriting existing records.
 */
async function seed(): Promise<void> {
  const env = loadEnv();

  if (env.isProduction && !env.allowProdSeed) {
    throw new Error(
      "[zay:seed] Refusing to run development seed in production (NODE_ENV=production). Set ZAY_ALLOW_PROD_SEED=true to override explicitly.",
    );
  }

  const client = createDbClient(env.databaseUrl, allCoreTables);
  const { db } = client;
  const linkStore = new PostgresLinkStore(db);

  try {
    const seededRegions = await seedCurrenciesAndRegions(db);
    await seedTaxes(db);
    const { defaultChannelId, locationIds } = await seedChannelLocationsAndShipping(db, linkStore);
    const { typeIds, collectionIds, categoryIds } = await seedTaxonomyAndReasons(db);

    await seedStoreAndApiKey(
      db,
      linkStore,
      seededRegions[0]!.id,
      defaultChannelId,
      locationIds[0]!,
    );

    const seededCustomers = await seedCustomersAndGroups(db);
    const seededProducts = await seedProductsAndInventory(db, linkStore, {
      defaultChannelId,
      locationIds,
      typeIds,
      collectionIds,
      categoryIds,
    });

    await seedPriceListAndPromotion(db, seededProducts);
    await seedOrdersAndDrafts(db, {
      defaultChannelId,
      regions: seededRegions,
      customers: seededCustomers,
      products: seededProducts,
    });

    console.info("[Seed] Seed complete");
  } finally {
    await client.close();
  }
}

seed().catch((err) => {
  console.error("[Seed] Failed to seed database", { error: err });
  process.exit(1);
});
