import { STOREFRONT_DEFAULTS } from "@zay/config/client";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { StorefrontProviders } from "@/shared/components/Providers";
import { StorefrontFooter } from "@/shared/components/StorefrontFooter";
import { StorefrontHeader } from "@/shared/components/StorefrontHeader";
import { resolveStoreContext } from "@/shared/lib/region";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("zay_storefront_theme");if(t==="dark"){document.documentElement.classList.add("dark");document.documentElement.setAttribute("data-theme","dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await resolveStoreContext();
  return {
    title: {
      default: ctx.storeName || STOREFRONT_DEFAULTS.storefrontTitle,
      template: `%s | ${ctx.storeName || STOREFRONT_DEFAULTS.storeName}`,
    },
    description: "Minimalist online storefront",
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const ctx = await resolveStoreContext();

  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static inline pre-paint theme bootstrap */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        suppressHydrationWarning
        className="flex min-h-screen flex-col bg-white text-neutral-950 antialiased selection:bg-neutral-900 selection:text-white"
      >
        <StorefrontProviders>
          <StorefrontHeader storeName={ctx.storeName} />
          <div className="flex-1">{children}</div>
          <StorefrontFooter
            storeName={ctx.storeName}
            regions={ctx.regions}
            activeRegionId={ctx.activeRegion?.id ?? null}
          />
        </StorefrontProviders>
      </body>
    </html>
  );
}
