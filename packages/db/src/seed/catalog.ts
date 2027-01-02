import { eq } from "drizzle-orm";
import { generateEntityId } from "../id.js";
import {
  productSalesChannelLink,
  variantInventoryItemLink,
  variantPriceSetLink,
} from "../links/core-links.js";
import {
  inventoryItems,
  inventoryLevels,
  priceLists,
  priceSets,
  prices,
  productCategoryProducts,
  productOptions,
  products,
  productVariants,
  promotions,
} from "../schemas/index.js";
import {
  PRODUCT_ADJECTIVES,
  PRODUCT_NOUNS,
  SEED_PRODUCT_COUNT,
  VARIANT_EDITIONS,
  VARIANTS_PER_PRODUCT,
} from "./fixtures.js";
import {
  buildCurrencyPrices,
  type SeedContext,
  type SeedDb,
  type SeededProductSummary,
} from "./types.js";

function getProductVariantEditions(productIndex: number): string[] {
  return Array.from(
    { length: VARIANTS_PER_PRODUCT },
    (_, variantIndex) => VARIANT_EDITIONS[(productIndex + variantIndex) % VARIANT_EDITIONS.length]!,
  );
}

async function seedVariantWithPricingAndInventory(
  { db, linkStore }: SeedContext,
  params: {
    productId: string;
    productTitle: string;
    productIndex: number;
    variantTitle: string;
    variantRank: number;
    sku: string;
    pricesByCurrency: Record<string, number>;
    locationIds: string[];
  },
): Promise<{ variantId: string; priceSetId: string }> {
  const variantId = generateEntityId("var");
  const priceSetId = generateEntityId("pset");
  const inventoryItemId = generateEntityId("iitem");

  await db.insert(productVariants).values({
    id: variantId,
    productId: params.productId,
    title: params.variantTitle,
    sku: params.sku,
    options: { Edition: params.variantTitle },
    manageInventory: true,
    allowBackorder: false,
    variantRank: params.variantRank,
  });

  await db.insert(priceSets).values({ id: priceSetId });
  await db.insert(prices).values(
    Object.entries(params.pricesByCurrency).map(([currencyCode, amount]) => ({
      id: generateEntityId("price"),
      priceSetId,
      currencyCode,
      amount,
    })),
  );

  await db.insert(inventoryItems).values({
    id: inventoryItemId,
    sku: params.sku,
    title: `${params.productTitle} (${params.variantTitle})`,
    requiresShipping: true,
  });
  await db.insert(inventoryLevels).values(
    params.locationIds.map((locationId, locationIndex) => ({
      id: generateEntityId("ilev"),
      inventoryItemId,
      locationId,
      stockedQuantity:
        40 + ((params.productIndex + params.variantRank * 11 + locationIndex * 7) % 60),
      reservedQuantity: 0,
      incomingQuantity: locationIndex === 0 ? 10 : 0,
    })),
  );

  await linkStore.create(variantPriceSetLink, variantId, priceSetId);
  await linkStore.create(variantInventoryItemLink, variantId, inventoryItemId);

  return { variantId, priceSetId };
}

async function backfillMissingVariants(
  seedContext: SeedContext,
  existingProducts: Array<typeof products.$inferSelect>,
  locationIds: string[],
): Promise<SeededProductSummary[]> {
  const [existingVariants, existingOptions] = await Promise.all([
    seedContext.db.select().from(productVariants),
    seedContext.db.select().from(productOptions),
  ]);

  const variantsByProductId = new Map<string, Array<typeof productVariants.$inferSelect>>();
  for (const variant of existingVariants) {
    const productVariantList = variantsByProductId.get(variant.productId);
    if (productVariantList) {
      productVariantList.push(variant);
    } else {
      variantsByProductId.set(variant.productId, [variant]);
    }
  }
  const optionByProductId = new Map(existingOptions.map((option) => [option.productId, option]));

  let backfilledCount = 0;
  const summaries: SeededProductSummary[] = [];

  for (
    let productIndex = 0;
    productIndex < Math.min(existingProducts.length, SEED_PRODUCT_COUNT);
    productIndex++
  ) {
    const product = existingProducts[productIndex]!;
    const currentVariants = variantsByProductId.get(product.id) ?? [];
    const baseUsdCents = 1500 + (productIndex % 20) * 500;
    const editions = getProductVariantEditions(productIndex);
    const existingTitles = new Set(currentVariants.map((variant) => variant.title));
    const productNumber = String(productIndex + 1).padStart(3, "0");

    let nextRank = currentVariants.length;
    for (
      let variantIndex = 0;
      variantIndex < editions.length && nextRank < VARIANTS_PER_PRODUCT;
      variantIndex++
    ) {
      const edition = editions[variantIndex]!;
      if (existingTitles.has(edition)) {
        continue;
      }

      await seedVariantWithPricingAndInventory(seedContext, {
        productId: product.id,
        productTitle: product.title,
        productIndex,
        variantTitle: edition,
        variantRank: nextRank,
        sku: `ZAY-${productNumber}-${nextRank + 1}`,
        pricesByCurrency: buildCurrencyPrices(baseUsdCents + nextRank * 200),
        locationIds,
      });
      existingTitles.add(edition);
      nextRank++;
      backfilledCount++;
    }

    const productOption = optionByProductId.get(product.id);
    const allOptionValues = Array.from(existingTitles);
    if (productOption && productOption.values.length < allOptionValues.length) {
      await seedContext.db
        .update(productOptions)
        .set({ values: allOptionValues })
        .where(eq(productOptions.id, productOption.id));
    }

    const primaryVariant = currentVariants[0];
    summaries.push({
      productId: product.id,
      variantId: primaryVariant?.id ?? generateEntityId("var"),
      priceSetId: "",
      title: product.title,
      variantTitle: primaryVariant?.title ?? editions[0]!,
      sku: primaryVariant?.sku ?? `ZAY-${productNumber}-1`,
      pricesByCurrency: buildCurrencyPrices(baseUsdCents),
    });
  }

  if (backfilledCount > 0) {
    console.info(
      `[Seed] Backfilled ${backfilledCount} missing variants & inventory items across existing products`,
    );
  }

  return summaries;
}

export async function seedProductsAndInventory(
  seedContext: SeedContext,
  deps: {
    defaultChannelId: string;
    locationIds: string[];
    typeIds: string[];
    collectionIds: string[];
    categoryIds: string[];
  },
): Promise<SeededProductSummary[]> {
  const existingProducts = await seedContext.db.select().from(products);
  if (existingProducts.length >= SEED_PRODUCT_COUNT) {
    return backfillMissingVariants(seedContext, existingProducts, deps.locationIds);
  }

  const existingHandles = new Set(existingProducts.map((product) => product.handle));
  const summaries: SeededProductSummary[] = [];
  let seededVariantsCount = 0;

  for (let productIndex = 0; productIndex < SEED_PRODUCT_COUNT; productIndex++) {
    const adjective =
      PRODUCT_ADJECTIVES[Math.floor(productIndex / 10) % PRODUCT_ADJECTIVES.length]!;
    const noun = PRODUCT_NOUNS[productIndex % PRODUCT_NOUNS.length]!;
    const productNumber = String(productIndex + 1).padStart(3, "0");
    const handle = `${adjective.toLowerCase()}-${noun.toLowerCase().replace(/\s+/g, "-")}-${productNumber}`;

    if (existingHandles.has(handle)) {
      continue;
    }

    const title = `${adjective} ${noun} #${productNumber}`;
    const editions = getProductVariantEditions(productIndex);
    const baseUsdCents = 1500 + (productIndex % 20) * 500;
    const productId = generateEntityId("prod");

    await seedContext.db.insert(products).values({
      id: productId,
      title,
      subtitle: `${adjective} collection edition`,
      handle,
      description: `Clean-room seeded ${title.toLowerCase()} for ZayJS catalog testing.`,
      status: "published",
      collectionId: deps.collectionIds[productIndex % deps.collectionIds.length] ?? null,
      typeId: deps.typeIds[productIndex % deps.typeIds.length] ?? null,
    });

    await seedContext.db.insert(productOptions).values({
      id: generateEntityId("opt"),
      productId,
      title: "Edition",
      values: editions,
    });

    const categoryId = deps.categoryIds[productIndex % deps.categoryIds.length];
    if (categoryId) {
      await seedContext.db
        .insert(productCategoryProducts)
        .values({ productId, productCategoryId: categoryId })
        .onConflictDoNothing();
    }

    await seedContext.linkStore.create(productSalesChannelLink, productId, deps.defaultChannelId);

    for (let variantIndex = 0; variantIndex < editions.length; variantIndex++) {
      const variantTitle = editions[variantIndex]!;
      const sku = `ZAY-${productNumber}-${variantIndex + 1}`;
      const pricesByCurrency = buildCurrencyPrices(baseUsdCents + variantIndex * 200);
      const { variantId, priceSetId } = await seedVariantWithPricingAndInventory(seedContext, {
        productId,
        productTitle: title,
        productIndex,
        variantTitle,
        variantRank: variantIndex,
        sku,
        pricesByCurrency,
        locationIds: deps.locationIds,
      });
      seededVariantsCount++;

      if (variantIndex === 0) {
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
    }
  }

  console.info(
    `[Seed] Seeded ${summaries.length} products, ${seededVariantsCount} variants & ${seededVariantsCount} inventory items`,
  );
  return summaries;
}

export async function seedPriceListAndPromotion(
  db: SeedDb,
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

    const featuredProducts = seededProducts.filter((product) => product.priceSetId).slice(0, 10);
    if (featuredProducts.length > 0) {
      await db.insert(prices).values(
        featuredProducts.map((product) => ({
          id: generateEntityId("price"),
          priceSetId: product.priceSetId,
          priceListId,
          currencyCode: "mmk",
          amount: Math.round((product.pricesByCurrency.mmk ?? 35000) * 0.85),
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
