import type { Metadata } from "next";
import { CheckoutView } from "@/features/checkout/components/CheckoutView";
import { ZayBreadcrumbs } from "@/shared/components/ZayBreadcrumbs";
import { ROUTES } from "@/shared/constants/routes";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return (
    <>
      <ZayBreadcrumbs
        className="mx-auto max-w-6xl px-4 pt-4 sm:px-6"
        items={[{ label: "Shop", href: ROUTES.catalog }, { label: "Checkout" }]}
      />
      <CheckoutView />
    </>
  );
}
