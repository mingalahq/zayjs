"use client";

import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
} from "@tabler/icons-react";
import Image from "next/image";
import { useState } from "react";

interface ShowcaseSlide {
  id: string;
  group: "admin" | "storefront";
  label: string;
  url: string;
  src: string;
  alt: string;
}

const SLIDES: readonly ShowcaseSlide[] = [
  {
    id: "admin-orders",
    group: "admin",
    label: "Orders",
    url: "admin.zay.store/orders",
    src: "/screenshots/admin-orders.jpg",
    alt: "Zay Admin Orders table with multi-currency totals, payment and fulfillment statuses",
  },
  {
    id: "admin-order-detail",
    group: "admin",
    label: "Order Detail",
    url: "admin.zay.store/orders/ord_01M9ZC5DWK",
    src: "/screenshots/admin-order-detail.jpg",
    alt: "Zay Admin Order Detail with summary, customer, shipping address, and refund controls",
  },
  {
    id: "admin-invoice",
    group: "admin",
    label: "Invoice PDF",
    url: "admin.zay.store/orders/ord_01M9ZC5DWK",
    src: "/screenshots/admin-order-invoice.jpg",
    alt: "Zay Admin printable and downloadable PDF invoice drawer",
  },
  {
    id: "admin-store-settings",
    group: "admin",
    label: "Settings",
    url: "admin.zay.store/settings/store",
    src: "/screenshots/admin-store-settings.jpg",
    alt: "Zay Admin Store Profile with contextual Change History audit log table",
  },
  {
    id: "admin-command",
    group: "admin",
    label: "Quick Jump",
    url: "admin.zay.store",
    src: "/screenshots/admin-command-palette.jpg",
    alt: "Zay Admin keyboard command palette for quick navigation",
  },
  {
    id: "storefront-catalog",
    group: "storefront",
    label: "Catalog",
    url: "shop.zay.store",
    src: "/screenshots/storefront-catalog.jpg",
    alt: "Zay Storefront 4-column product catalog with collection filters and search",
  },
  {
    id: "storefront-bag",
    group: "storefront",
    label: "Shopping Bag",
    url: "shop.zay.store",
    src: "/screenshots/storefront-bag-drawer.jpg",
    alt: "Zay Storefront slide-over shopping bag drawer with quantity controls",
  },
  {
    id: "storefront-checkout",
    group: "storefront",
    label: "Checkout",
    url: "shop.zay.store/checkout",
    src: "/screenshots/storefront-checkout.jpg",
    alt: "Zay Storefront checkout with saved addresses, shipping methods, and promo codes",
  },
  {
    id: "storefront-confirmation",
    group: "storefront",
    label: "Confirmation",
    url: "shop.zay.store/orders/ord_01MA9MZF9T",
    src: "/screenshots/storefront-order-confirmation.jpg",
    alt: "Zay Storefront order confirmation with progress tracker and order summary",
  },
];

export function HeroShowcase() {
  const [activeIndex, setActiveIndex] = useState(0);
  const active = SLIDES[activeIndex] ?? SLIDES[0]!;

  const activeGroup = active.group;
  const groupSlides = SLIDES.filter((slide) => slide.group === activeGroup);

  function selectGroup(group: "admin" | "storefront") {
    const idx = SLIDES.findIndex((slide) => slide.group === group);
    if (idx !== -1) {
      setActiveIndex(idx);
    }
  }

  function step(delta: number) {
    setActiveIndex((prev) => (prev + delta + SLIDES.length) % SLIDES.length);
  }

  return (
    <div className="relative w-full">
      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 left-8 h-56 w-56 rounded-full bg-indigo-500/10 blur-3xl dark:bg-indigo-400/12"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-10 right-8 h-56 w-56 rounded-full bg-sky-500/10 blur-3xl dark:bg-sky-400/12"
      />

      {/* Top App Switcher & Slide Pills */}
      <div className="relative mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Preview application"
          className="inline-flex rounded-xl border border-fd-border bg-fd-card/80 p-0.5 shadow-xs backdrop-blur-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeGroup === "admin"}
            onClick={() => selectGroup("admin")}
            className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeGroup === "admin"
                ? "bg-fd-primary text-fd-primary-foreground shadow-xs"
                : "text-fd-muted-foreground hover:text-fd-foreground"
            }`}
          >
            Admin Console
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeGroup === "storefront"}
            onClick={() => selectGroup("storefront")}
            className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeGroup === "storefront"
                ? "bg-fd-primary text-fd-primary-foreground shadow-xs"
                : "text-fd-muted-foreground hover:text-fd-foreground"
            }`}
          >
            Storefront
          </button>
        </div>

        <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {groupSlides.map((slide) => {
            const slideIdx = SLIDES.findIndex((s) => s.id === slide.id);
            const isSelected = slideIdx === activeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => setActiveIndex(slideIdx)}
                className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  isSelected
                    ? "bg-fd-accent text-fd-foreground ring-1 ring-fd-border"
                    : "text-fd-muted-foreground hover:bg-fd-accent/50 hover:text-fd-foreground"
                }`}
              >
                {slide.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Browser Frame */}
      <div className="relative overflow-hidden rounded-2xl border border-fd-border bg-white shadow-2xl shadow-slate-950/10 dark:shadow-black/40">
        {/* Chrome Bar */}
        <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/90 px-3.5 py-2">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          </div>

          <div className="mx-3 flex-1 truncate rounded-md border border-slate-200/80 bg-white px-2.5 py-0.5 text-center font-mono text-[11px] text-slate-500">
            {active.url}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous screenshot"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next screenshot"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Screenshot Canvas */}
        <div className="relative aspect-[2000/1184] w-full bg-white">
          <Image
            key={active.id}
            src={active.src}
            alt={active.alt}
            width={2000}
            height={1184}
            priority
            sizes="(max-width: 768px) 100vw, 55vw"
            className="h-full w-full object-cover object-top"
          />
        </div>
      </div>
    </div>
  );
}
