import { loadEnv } from "@zay/config";
import { defineConfig } from "@zay/types";

const env = loadEnv();

export default defineConfig({
  server: {
    port: env.port,
    corsOrigins: env.corsOrigins,
  },
  database: {
    url: env.databaseUrl,
  },
  providers: {
    payment: "manual",
    tax: "flat-rate-tax",
    fulfillment: "flat-rate",
    storage: "local-disk",
    notification: "console",
  },
  providerOptions: {
    flatRateTaxRate: 0.05,
    flatRateShippingAmount: 500,
    localStorageDir: env.storageDir,
  },
  modules: [
    {
      resolve: "@zay/wishlist",
      options: {
        enabled: true,
        maxItemsPerCustomer: 100,
      },
    },
  ],
  plugins: [
    {
      resolve: "@zay/queue-bullmq",
      options: {
        redisUrl: env.redisUrl,
      },
    },
  ],
});
