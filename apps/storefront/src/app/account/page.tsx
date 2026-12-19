import type { Metadata } from "next";
import { AccountView } from "@/features/account/components/AccountView";
import { ZayBreadcrumbs } from "@/shared/components/ZayBreadcrumbs";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Account",
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return (
    <>
      <ZayBreadcrumbs
        className="mx-auto max-w-5xl px-4 pt-4 sm:px-6"
        items={[{ label: "Shop", href: "/#catalog" }, { label: "Account" }]}
      />
      <AccountView />
    </>
  );
}
