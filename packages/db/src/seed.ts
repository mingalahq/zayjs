import { loadEnv } from "@zay/config";
import { createDbClient } from "./client.js";
import { PostgresLinkStore } from "./links/postgres-link-store.js";
import { allCoreTables } from "./schemas/index.js";
import { seedPriceListAndPromotion, seedProductsAndInventory } from "./seed/catalog.js";
import { seedCustomersAndGroups } from "./seed/customers.js";
import { seedOrdersAndDrafts } from "./seed/orders.js";
import {
  seedChannelLocationsAndShipping,
  seedCurrenciesAndRegions,
  seedStoreAndApiKey,
  seedTaxes,
  seedTaxonomyAndReasons,
} from "./seed/store.js";

/**
 * Non-destructive, idempotent development seed for `zay_dev`.
 * Safe to run multiple times without duplicating or overwriting existing records.
 */
async function seed(): Promise<void> {
  const env = loadEnv();

  if (env.isProduction && !env.allowProdSeed) {
    throw new Error(
      "[zay:seed] Refusing to run development seed in production (NODE_ENV=production). Set ALLOW_PROD_SEED=true to override explicitly.",
    );
  }

  const client = createDbClient(env.databaseUrl, allCoreTables);
  const seedContext = { db: client.db, linkStore: new PostgresLinkStore(client.db) };

  try {
    const seededRegions = await seedCurrenciesAndRegions(seedContext.db);
    await seedTaxes(seedContext.db);
    const { defaultChannelId, locationIds } = await seedChannelLocationsAndShipping(seedContext);
    const { typeIds, collectionIds, categoryIds } = await seedTaxonomyAndReasons(seedContext.db);

    await seedStoreAndApiKey(seedContext, {
      regionId: seededRegions[0]!.id,
      channelId: defaultChannelId,
      locationId: locationIds[0]!,
    });

    const seededCustomers = await seedCustomersAndGroups(seedContext.db);
    const seededProducts = await seedProductsAndInventory(seedContext, {
      defaultChannelId,
      locationIds,
      typeIds,
      collectionIds,
      categoryIds,
    });

    await seedPriceListAndPromotion(seedContext.db, seededProducts);
    await seedOrdersAndDrafts(seedContext.db, {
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

seed().catch((error) => {
  console.error("[Seed] Failed to seed database", { error });
  process.exit(1);
});
