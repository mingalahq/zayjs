"use client";

import { Button, Card } from "@zay/ui";
import { getErrorMessage } from "@/shared/lib/format";

export function QueryErrorState({
  compact = false,
  title = "Unable to load data",
  error,
  onRetry,
}: {
  compact?: boolean;
  title?: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const message = getErrorMessage(error, "Please check your connection and try again.");

  if (compact) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50/70 p-3.5 text-xs ring-1 ring-rose-200/70"
      >
        <div className="min-w-0">
          <p className="font-medium text-rose-950">{title}</p>
          <p className="mt-0.5 text-rose-700">{message}</p>
        </div>
        {onRetry && (
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  return (
    <Card role="alert" className="flex flex-col items-center justify-center py-10 text-center">
      <p className="text-sm font-semibold text-neutral-950">{title}</p>
      <p className="mt-1 max-w-md text-xs text-neutral-500">{message}</p>
      {onRetry && (
        <Button type="button" size="sm" variant="secondary" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Card>
  );
}
