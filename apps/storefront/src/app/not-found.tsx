import { ZayBreadcrumbs } from "@/shared/components/ZayBreadcrumbs";
import { ROUTES } from "@/shared/constants/routes";

export default function StorefrontNotFound() {
  return (
    <>
      <ZayBreadcrumbs
        className="mx-auto max-w-6xl px-4 pt-4 sm:px-6"
        items={[{ label: "Shop", href: ROUTES.catalog }, { label: "Page not found" }]}
      />
      <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-400">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-neutral-500">
          The item or page you are looking for is no longer available.
        </p>
      </main>
    </>
  );
}
