import { loadEnv } from "@zay/config";
import { eq } from "drizzle-orm";
import { createDbClient } from "./client.js";
import { generateEntityId } from "./id.js";
import {
  productSalesChannelLink,
  salesChannelStockLocationLink,
  variantInventoryItemLink,
  variantPriceSetLink,
} from "./links/core-links.js";
import { PostgresLinkStore } from "./links/postgres-link-store.js";
import {
  allCoreTables,
  apiKeys,
  currencies,
  customerGroups,
  customers,
  inventoryItems,
  inventoryLevels,
  priceSets,
  prices,
  productCategories,
  productCollections,
  productOptions,
  products,
  productVariants,
  promotions,
  regionCountries,
  regions,
  salesChannels,
  stockLocations,
  stores,
} from "./schemas/index.js";

/**
 * Non-destructive, idempotent starter seed for `zay_dev`.
 * Safe to run multiple times without duplicating or overwriting existing records.
 */
async function seed(): Promise<void> {
  const env = loadEnv();

  if (env.isProduction && !env.allowProdSeed) {
    throw new Error(
      "[zay:seed] Refusing to run development seed in production (NODE_ENV=production). Set ZAY_ALLOW_PROD_SEED=true to override explicitly.",
    );
  }

  const url = env.databaseUrl;
  const client = createDbClient(url, allCoreTables);
  const { db } = client;
  const linkStore = new PostgresLinkStore(db);

  try {
    // 1. Baseline Currencies
    const baseCurrencies = [
      { code: "usd", symbol: "$", symbolNative: "$", name: "US Dollar", decimalDigits: 2 },
      { code: "mmk", symbol: "MMK", symbolNative: "Ks", name: "Myanmar Kyat", decimalDigits: 0 },
      { code: "thb", symbol: "THB", symbolNative: "฿", name: "Thai Baht", decimalDigits: 2 },
    ];

    for (const cur of baseCurrencies) {
      await db.insert(currencies).values(cur).onConflictDoNothing();
    }

    // 2. Default Regions
    const existingRegions = await db.select().from(regions);

    if (existingRegions.length === 0) {
      const globalRegionId = generateEntityId("reg");
      const mmRegionId = generateEntityId("reg");
      await db.insert(regions).values([
        {
          id: globalRegionId,
          name: "Global (USD)",
          currencyCode: "usd",
          taxInclusive: false,
          automaticTaxes: true,
          paymentProviderIds: ["manual"],
          fulfillmentProviderIds: ["flat-rate"],
        },
        {
          id: mmRegionId,
          name: "Myanmar (MMK)",
          currencyCode: "mmk",
          taxInclusive: true,
          automaticTaxes: true,
          paymentProviderIds: ["manual"],
          fulfillmentProviderIds: ["flat-rate"],
        },
      ]);

      await db
        .insert(regionCountries)
        .values([
          {
            iso2: "us",
            iso3: "usa",
            name: "UNITED STATES",
            displayName: "United States",
            regionId: globalRegionId,
          },
          {
            iso2: "mm",
            iso3: "mmr",
            name: "MYANMAR",
            displayName: "Myanmar",
            regionId: mmRegionId,
          },
        ])
        .onConflictDoNothing();
      console.info("[Seed] Created default regions (Global USD, Myanmar MMK)");
    }

    // 3. Default Sales Channel
    const existingChannels = await db.select().from(salesChannels);
    const existingChannel = existingChannels[0];
    let defaultChannelId: string;

    if (existingChannel) {
      defaultChannelId = existingChannel.id;
    } else {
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

    // 4. Default Stock Location + Link to Default Sales Channel
    const existingLocations = await db.select().from(stockLocations);
    const existingLocation = existingLocations[0];
    let mainWarehouseId: string;

    if (existingLocation) {
      mainWarehouseId = existingLocation.id;
    } else {
      mainWarehouseId = generateEntityId("sloc");
      await db.insert(stockLocations).values({
        id: mainWarehouseId,
        name: "Main Warehouse",
        address: {
          address1: "100 Commerce St",
          city: "Yangon",
          countryCode: "mm",
        },
      });
      await linkStore.create(salesChannelStockLocationLink, defaultChannelId, mainWarehouseId);
      console.info("[Seed] Created Main Warehouse and linked to Default Storefront");
    }

    // 5. Sample Published Products + Variants + Price Sets + Inventory Items/Levels + Links
    const samples = [
      {
        handle: "essential-cotton-tee",
        title: "Essential Cotton Tee",
        subtitle: "240gsm organic heavyweight cotton",
        description: "Minimalist everyday crewneck tee built for clean-room headless demos.",
        variantTitle: "Black / M",
        sku: "TEE-BLK-M",
        usdAmount: 2900,
        mmkAmount: 45000,
      },
      {
        handle: "canvas-studio-tote",
        title: "Canvas Studio Tote",
        subtitle: "16oz waxed cotton canvas",
        description: "Structured studio tote bag with laptop sleeve and reinforced handles.",
        variantTitle: "Natural / One Size",
        sku: "TOTE-NAT-OS",
        usdAmount: 4200,
        mmkAmount: 68000,
      },
    ];

    for (const item of samples) {
      let variantId: string | undefined;
      const existing = await db
        .select()
        .from(products)
        .where(eq(products.handle, item.handle))
        .limit(1);

      const existingProduct = existing[0];
      if (!existingProduct) {
        const productId = generateEntityId("prod");
        const optionId = generateEntityId("opt");
        variantId = generateEntityId("var");
        const priceSetId = generateEntityId("pset");

        await db.insert(products).values({
          id: productId,
          title: item.title,
          subtitle: item.subtitle,
          handle: item.handle,
          description: item.description,
          status: "published",
        });

        await db.insert(productOptions).values({
          id: optionId,
          productId,
          title: "Edition",
          values: [item.variantTitle],
        });

        await db.insert(productVariants).values({
          id: variantId,
          productId,
          title: item.variantTitle,
          sku: item.sku,
          options: { Edition: item.variantTitle },
          manageInventory: true,
          allowBackorder: false,
          variantRank: 0,
        });

        await db.insert(priceSets).values({ id: priceSetId });
        await db.insert(prices).values([
          {
            id: generateEntityId("price"),
            priceSetId,
            currencyCode: "usd",
            amount: item.usdAmount,
          },
          {
            id: generateEntityId("price"),
            priceSetId,
            currencyCode: "mmk",
            amount: item.mmkAmount,
          },
        ]);

        await linkStore.create(productSalesChannelLink, productId, defaultChannelId);
        await linkStore.create(variantPriceSetLink, variantId, priceSetId);
        console.info(`[Seed] Seeded product "${item.title}"`);
      } else {
        const existingVars = await db
          .select()
          .from(productVariants)
          .where(eq(productVariants.productId, existingProduct.id))
          .limit(1);
        variantId = existingVars[0]?.id;
      }

      // Ensure Inventory Item + Stock Level (50 units) exists for each seeded SKU
      const existingInv = await db
        .select()
        .from(inventoryItems)
        .where(eq(inventoryItems.sku, item.sku))
        .limit(1);

      if (existingInv.length === 0 && variantId) {
        const invId = generateEntityId("iitem");
        await db.insert(inventoryItems).values({
          id: invId,
          sku: item.sku,
          title: `${item.title} (${item.variantTitle})`,
          requiresShipping: true,
        });
        await db.insert(inventoryLevels).values({
          id: generateEntityId("ilev"),
          inventoryItemId: invId,
          locationId: mainWarehouseId,
          stockedQuantity: 50,
          reservedQuantity: 0,
          incomingQuantity: 0,
        });
        await linkStore.create(variantInventoryItemLink, variantId, invId);
        console.info(`[Seed] Seeded inventory "${item.sku}" (50 stocked at Main Warehouse)`);
      }
    }

    // 6. Default Customer Group & Sample Customer
    await db
      .insert(customerGroups)
      .values({ id: generateEntityId("cusgroup"), name: "VIP" })
      .onConflictDoNothing();

    const existingCustomers = await db.select().from(customers).limit(1);

    if (existingCustomers.length === 0) {
      await db.insert(customers).values({
        id: generateEntityId("cus"),
        email: "demo.customer@gmail.com",
        firstName: "Demo",
        lastName: "Customer",
        hasAccount: false,
      });
      console.info("[Seed] Seeded sample customer demo.customer@gmail.com");
    }

    // 7. Starter Promotion Code (WELCOME10 = 10% off)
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

    // 8. Starter Collection, Category, Store Settings & Publishable API Key
    await db
      .insert(productCollections)
      .values({ id: generateEntityId("pcol"), title: "Essentials", handle: "essentials" })
      .onConflictDoNothing();

    await db
      .insert(productCategories)
      .values({
        id: generateEntityId("pcat"),
        name: "Apparel",
        handle: "apparel",
        rank: 0,
        isActive: true,
        isInternal: false,
      })
      .onConflictDoNothing();

    const existingStores = await db.select().from(stores).limit(1);

    if (existingStores.length === 0) {
      const regList = await db.select().from(regions).limit(1);
      await db.insert(stores).values({
        id: generateEntityId("store"),
        name: "Zay Commerce",
        defaultCurrencyCode: "mmk",
        supportedCurrencyCodes: ["mmk", "thb", "usd"],
        defaultRegionId: regList[0]?.id ?? null,
        defaultSalesChannelId: defaultChannelId,
        defaultLocationId: mainWarehouseId,
      });
      console.info("[Seed] Created default Store Settings");
    }

    const existingKeys = await db.select().from(apiKeys).limit(1);

    if (existingKeys.length === 0) {
      await db.insert(apiKeys).values({
        id: generateEntityId("apk"),
        title: "Storefront Key",
        type: "publishable",
        token: "pk_dev_storefront_0123456789abcdef",
        redacted: "pk_dev_***cdef",
        createdBy: "seed",
      });
      console.info("[Seed] Created default Publishable API Key");
    }

    console.info("[Seed] Seed complete");
  } finally {
    await client.close();
  }
}

seed().catch((err) => {
  console.error("[Seed] Failed to seed database", { error: err });
  process.exit(1);
});
