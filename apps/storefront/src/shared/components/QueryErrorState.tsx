"use client";

import { IconAlertCircle as AlertCircle, IconRefresh as RefreshCw } from "@tabler/icons-react";
import { Button, Card } from "@zay/ui";
import { getErrorMessage } from "@/shared/lib/format";

export function QueryErrorState({
  error,
  onRetry,
  title = "Unable to load data",
  compact = false,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  compact?: boolean;
}) {
  const message = getErrorMessage(error, "Please check your connection and try again.");

  if (compact) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50/70 p-3.5 text-xs ring-1 ring-rose-200/70"
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium text-rose-950">{title}</p>
            <p className="mt-0.5 text-rose-700">{message}</p>
          </div>
        </div>
        {onRetry && (
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            Try again
          </Button>
        )}
      </div>
    );
  }

  return (
    <Card role="alert" className="flex flex-col items-center justify-center py-10 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="mt-3 text-sm font-semibold text-neutral-950">{title}</p>
      <p className="mt-1 max-w-md text-xs text-neutral-500">{message}</p>
      {onRetry && (
        <Button type="button" size="sm" variant="secondary" className="mt-4" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Try again
        </Button>
      )}
    </Card>
  );
}
