"use client";

import { IconCheck as Check, IconCopy as Copy } from "@tabler/icons-react";
import { useState } from "react";

const TABS = [
  {
    id: "config",
    label: "zay.config.ts",
    hint: "Server, database, and built-in provider defaults in one file",
    code: `import { loadEnv } from "@zay/config";
import { defineConfig } from "@zay/types";

const env = loadEnv();

export default defineConfig({
  server: { port: env.port, corsOrigins: env.corsOrigins },
  database: { url: env.databaseUrl },
  providers: {
    payment: "manual",
    fulfillment: "flat-rate",
    tax: "flat-rate-tax",
    storage: "local-disk",
    notification: "console",
  },
  providerOptions: {
    flatRateShippingAmount: 500,
    flatRateTaxRate: 0.05,
  },
});`,
  },
  {
    id: "sdk",
    label: "Storefront SDK",
    hint: "Shared typed SDK for Web and React Native",
    code: `import { createIdempotencyKey, createZaySDK, withIdempotency } from "@zay/js-sdk";

const zay = createZaySDK({ baseUrl: "https://api.yourstore.com" });

const { cart } = await zay.store.carts.create({ regionId: "reg_mm" });
await zay.store.carts.addLineItem(cart.id, { variantId: "var_1", quantity: 1 });

const key = createIdempotencyKey("checkout_");
const { order } = await zay.store.carts.complete(cart.id, withIdempotency(key));`,
  },
  {
    id: "plugin",
    label: "Custom Plugin",
    hint: "React to domain events without touching core",
    code: `import { definePlugin } from "@zay/types";

export default () =>
  definePlugin({
    name: "@acme/order-alerts",
    version: "1.0.0",
    setup(ctx) {
      ctx.events.subscribe("order.placed", async ({ orderId }) => {
        await ctx.providers.getNotificationByChannel("sms").send({
          channel: "sms", to: "+95900000000", template: "order.placed", data: { orderId },
        });
      });
    },
  });`,
  },
] as const;

export function HeroPreview() {
  const [activeId, setActiveId] = useState<(typeof TABS)[number]["id"]>("config");
  const [copied, setCopied] = useState(false);

  const active = TABS.find((t) => t.id === activeId) ?? TABS[0];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(active.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="mx-auto mt-8 w-full max-w-3xl overflow-hidden rounded-2xl border border-fd-border bg-neutral-950 text-left shadow-xl">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-neutral-900/90 px-3 py-2 sm:px-4 sm:py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.map((tab) => {
            const isActive = tab.id === active.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveId(tab.id)}
                className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  isActive ? "bg-white/12 text-white" : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs text-neutral-400 transition hover:bg-white/10 hover:text-white"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>

      <pre className="overflow-x-auto p-5 font-mono text-[13px] leading-relaxed text-neutral-100">
        <code>{active.code}</code>
      </pre>

      <div className="border-t border-white/10 bg-neutral-900/60 px-4 py-2 text-xs text-neutral-400">
        {active.hint}
      </div>
    </div>
  );
}
