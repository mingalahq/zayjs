"use client";

import {
  IconMenu as Menu,
  IconMoon as Moon,
  IconShoppingBag as ShoppingBag,
  IconSun as Sun,
  IconUser as User,
  IconX as X,
} from "@tabler/icons-react";
import { IconButton, ZayLogo } from "@zay/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useCart } from "@/features/cart/hooks/useCart";
import { TruncatedText } from "@/shared/components/TruncatedText";
import { ROUTES } from "@/shared/constants/routes";
import { useTheme } from "@/shared/hooks/useTheme";

function ThemeToggleButton() {
  const { isDark, mounted, toggleTheme } = useTheme();
  const showSun = mounted && isDark;

  return (
    <IconButton
      variant="ghost"
      size="md"
      aria-label={showSun ? "Switch to light mode" : "Switch to dark mode"}
      onClick={toggleTheme}
      className="rounded-full"
    >
      {showSun ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </IconButton>
  );
}

export function StorefrontHeader({ storeName }: { storeName: string }) {
  const pathname = usePathname();
  const { itemCount, openDrawer } = useCart();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isShop = pathname === ROUTES.home || pathname.startsWith(ROUTES.products);
  const isTrackOrder = pathname.startsWith(ROUTES.trackOrder);
  const isCheckout = pathname.startsWith(ROUTES.checkout);
  const isAccount = pathname.startsWith(ROUTES.account) || pathname.startsWith(ROUTES.orders);

  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200/70 bg-white/85 backdrop-blur-md">
      <div className="mx-auto grid h-14 max-w-6xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-4 sm:h-16 sm:grid-cols-[1fr_auto_1fr] sm:px-6">
        <div className="flex items-center">
          <IconButton
            variant="ghost"
            size="md"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="rounded-full sm:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </IconButton>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 text-sm font-medium text-neutral-600 sm:flex"
          >
            <Link
              href={ROUTES.catalog}
              aria-current={isShop ? "page" : undefined}
              className={
                isShop
                  ? "text-neutral-950 transition"
                  : "text-neutral-500 transition hover:text-neutral-950"
              }
            >
              Shop
            </Link>
            <Link
              href={ROUTES.trackOrder}
              aria-current={isTrackOrder ? "page" : undefined}
              className={
                isTrackOrder
                  ? "text-neutral-950 transition"
                  : "text-neutral-500 transition hover:text-neutral-950"
              }
            >
              Track order
            </Link>
          </nav>
        </div>

        <div className="flex min-w-0 justify-center">
          <Link
            href={ROUTES.home}
            onClick={() => setMobileMenuOpen(false)}
            className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-neutral-950 transition hover:opacity-75 sm:text-sm sm:tracking-[0.2em]"
          >
            <ZayLogo variant="storefront" size={22} className="shrink-0" />
            <TruncatedText className="max-w-[130px] sm:max-w-[160px]">{storeName}</TruncatedText>
          </Link>
        </div>

        <div className="flex items-center justify-end gap-2 sm:gap-3">
          <Link
            href={ROUTES.account}
            aria-label="Account"
            aria-current={isAccount ? "page" : undefined}
            className={
              isAccount
                ? "inline-flex h-9 w-9 items-center justify-center rounded-full bg-neutral-100 text-neutral-950 transition sm:hidden"
                : "inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-950 sm:hidden"
            }
          >
            <User className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href={ROUTES.account}
            aria-current={isAccount ? "page" : undefined}
            className={
              isAccount
                ? "hidden text-xs font-semibold text-neutral-950 transition sm:inline-block"
                : "hidden text-xs font-medium text-neutral-500 transition hover:text-neutral-950 sm:inline-block"
            }
          >
            Account
          </Link>
          <button
            type="button"
            aria-label={`Shopping bag, ${itemCount} ${itemCount === 1 ? "item" : "items"}`}
            onClick={openDrawer}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-neutral-100 px-2.5 py-1.5 text-xs font-medium text-neutral-900 transition hover:bg-neutral-200/80 sm:gap-2 sm:px-3.5"
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Bag</span>
            <span
              className={
                itemCount > 0
                  ? "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-neutral-950 px-1.5 text-[11px] font-semibold tabular-nums text-white"
                  : "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-neutral-200 px-1.5 text-[11px] font-semibold tabular-nums text-neutral-600"
              }
            >
              {itemCount}
            </span>
          </button>

          <ThemeToggleButton />
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-neutral-200/70 bg-white px-4 py-3 sm:hidden"
        >
          <div className="flex flex-col space-y-1 text-sm font-medium text-neutral-700">
            <Link
              href={ROUTES.catalog}
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-xl px-3 py-2 transition hover:bg-neutral-100 hover:text-neutral-950"
            >
              Shop
            </Link>
            <Link
              href={ROUTES.account}
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-xl px-3 py-2 transition hover:bg-neutral-100 hover:text-neutral-950"
            >
              Account &amp; Orders
            </Link>
            <Link
              href={ROUTES.checkout}
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-xl px-3 py-2 transition hover:bg-neutral-100 hover:text-neutral-950"
            >
              Checkout
            </Link>
            <Link
              href={ROUTES.trackOrder}
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-xl px-3 py-2 transition hover:bg-neutral-100 hover:text-neutral-950"
            >
              Track order
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
