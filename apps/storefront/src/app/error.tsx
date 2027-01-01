"use client";

import { IconAlertTriangle as AlertTriangle, IconRotate as RotateCcw } from "@tabler/icons-react";
import { Button, Card } from "@zay/ui";
import { useEffect } from "react";
import { ZayBreadcrumbs } from "@/shared/components/ZayBreadcrumbs";
import { ROUTES } from "@/shared/constants/routes";
import { getErrorMessage } from "@/shared/lib/format";

export default function StorefrontError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Storefront] Failed to render storefront route", { error });
  }, [error]);

  const rawMessage = getErrorMessage(error, "Unable to load this page right now.");
  const displayMessage = rawMessage.includes("Server Components render")
    ? "Unable to load this page right now."
    : rawMessage;

  return (
    <main className="mx-auto max-w-lg px-6 py-20">
      <ZayBreadcrumbs
        className="mb-6"
        items={[{ label: "Shop", href: ROUTES.catalog }, { label: "Error" }]}
      />
      <Card role="alert" className="text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-base font-semibold text-slate-900">Something went wrong</h1>
        <p className="mt-1 text-xs text-slate-500">{displayMessage}</p>
        <div className="mt-5 flex justify-center">
          <Button variant="secondary" onClick={reset}>
            <RotateCcw className="h-3.5 w-3.5" />
            Try again
          </Button>
        </div>
      </Card>
    </main>
  );
}
