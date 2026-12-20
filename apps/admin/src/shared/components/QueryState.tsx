import {
  IconAlertCircle as AlertCircle,
  IconRefresh as RefreshCw,
  IconShieldExclamation as ShieldAlert,
} from "@tabler/icons-react";
import { Button, Card, Skeleton } from "@zay/ui";
import { ZayApiError } from "@/shared/api/client";
import { getErrorMessage } from "@/shared/lib/format";

export function QueryErrorCard({
  error,
  onRetry,
  title,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  const isForbidden = error instanceof ZayApiError && error.status === 403;
  const heading = title ?? (isForbidden ? "Access restricted" : "Unable to load data");
  const message = getErrorMessage(error, "Check that @zay/server is running and try again.");

  return (
    <Card className="flex flex-col items-center justify-center py-12 text-center">
      <div
        className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
          isForbidden ? "bg-amber-50 text-amber-600" : "bg-rose-50 text-rose-600"
        }`}
      >
        {isForbidden ? <ShieldAlert className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
      </div>
      <p className="mt-3 text-sm font-semibold text-slate-900">{heading}</p>
      <p className="mt-1 max-w-md text-xs text-slate-500">{message}</p>
      {onRetry && !isForbidden && (
        <Button size="sm" variant="secondary" className="mt-4" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </Card>
  );
}

export function SectionTableLoadingSkeleton({
  rows = 3,
  withSearch = true,
}: {
  rows?: number;
  withSearch?: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-3 w-16" />
      </div>
      <Card className="space-y-4">
        {withSearch && <Skeleton className="h-9 w-64 max-w-full rounded-xl" />}
        <div className="divide-y divide-slate-100">
          {Array.from({ length: rows }, (_, idx) => `row-${idx}`).map((key) => (
            <div key={key} className="flex items-center justify-between gap-4 py-3">
              <Skeleton className="h-4 w-36 max-w-[40%]" />
              <Skeleton className="h-4 w-28 max-w-[30%]" />
              <Skeleton className="h-4 w-20 shrink-0" />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 pt-3">
          <Skeleton className="h-3 w-20" />
          <div className="flex gap-2">
            <Skeleton className="h-7 w-16 rounded-lg" />
            <Skeleton className="h-7 w-16 rounded-lg" />
          </div>
        </div>
      </Card>
    </div>
  );
}

export function PriceListDetailLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-8 w-52 max-w-full" />
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-5 w-14 rounded-full" />
          </div>
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-10" />
        </div>
      </div>

      <Card className="space-y-4">
        <Skeleton className="h-5 w-44" />
        <div className="divide-y divide-slate-100">
          {["p-1", "p-2", "p-3"].map((key) => (
            <div key={key} className="flex items-center justify-between gap-3 py-3">
              <Skeleton className="h-4 w-52 max-w-[60%]" />
              <div className="flex shrink-0 items-center gap-2">
                <Skeleton className="h-5 w-12 rounded-full" />
                <Skeleton className="h-4 w-20" />
              </div>
            </div>
          ))}
        </div>
      </Card>

      <SectionTableLoadingSkeleton />
    </div>
  );
}

export function OrderDetailLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-32" />
        </div>
      </div>

      <div className="space-y-6">
        <Card className="space-y-4">
          <Skeleton className="h-5 w-24" />
          <div className="divide-y divide-slate-100">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-40 max-w-full" />
                  <Skeleton className="h-3 w-56 max-w-full" />
                </div>
                <div className="shrink-0 space-y-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-16" />
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-4 w-full" />
          </div>
        </Card>

        <Card className="space-y-3">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-4 w-48 max-w-full" />
          <div className="flex gap-2">
            <Skeleton className="h-6 w-28 rounded-full" />
            <Skeleton className="h-6 w-28 rounded-full" />
          </div>
        </Card>

        <Card className="space-y-3">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-3 w-48 max-w-full" />
          <Skeleton className="h-3 w-40 max-w-full" />
          <Skeleton className="h-3 w-24" />
        </Card>

        {["pay", "ful", "ret", "act"].map((section) => (
          <Card key={section} className="space-y-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4 max-w-full" />
          </Card>
        ))}

        <SectionTableLoadingSkeleton />
      </div>
    </div>
  );
}

export function CustomerDetailLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-8 w-56 max-w-full" />
          <Skeleton className="h-3 w-48 max-w-full" />
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>

      <div className="space-y-6">
        <Card className="space-y-4">
          <Skeleton className="h-5 w-32" />
          <div className="space-y-4">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex justify-between gap-4">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-36 max-w-[60%]" />
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-40 max-w-full" />
            <Skeleton className="h-8 w-28 shrink-0" />
          </div>
          <Skeleton className="h-24 w-full rounded-xl" />
        </Card>

        <Card className="space-y-3">
          <Skeleton className="h-5 w-36" />
          <div className="flex gap-2">
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="h-6 w-28 rounded-full" />
          </div>
        </Card>

        <SectionTableLoadingSkeleton />

        <SectionTableLoadingSkeleton withSearch={false} />
      </div>
    </div>
  );
}

export function ProductDetailLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-8 w-56 max-w-full" />
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>

      <div className="space-y-6">
        <Card className="space-y-4">
          <Skeleton className="h-5 w-40" />
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_2fr]">
            <div className="min-w-0 space-y-3">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-40 w-40 max-w-full rounded-xl" />
              <Skeleton className="h-8 w-28" />
            </div>
            <div className="min-w-0 space-y-4">
              {[0, 1, 2].map((section) => (
                <div key={section} className="space-y-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-full" />
                  {section === 2 && <Skeleton className="h-4 w-3/4 max-w-full" />}
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
            <Skeleton className="h-5 w-64 max-w-full" />
            <Skeleton className="h-8 w-28" />
          </div>
          {[0, 1].map((row) => (
            <div
              key={row}
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 py-3.5"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-36 max-w-full" />
                <Skeleton className="h-3 w-48 max-w-full" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-6 w-20 rounded-full" />
                <Skeleton className="h-8 w-28" />
              </div>
            </div>
          ))}
        </Card>

        <Card className="space-y-3">
          <Skeleton className="h-5 w-28" />
          <div className="flex gap-2">
            <Skeleton className="h-6 w-28 rounded-full" />
            <Skeleton className="h-6 w-28 rounded-full" />
          </div>
        </Card>

        <Card className="space-y-4">
          <Skeleton className="h-5 w-24" />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56 max-w-full" />
            </div>
            <Skeleton className="h-4 w-24" />
          </div>
          {[0, 1].map((row) => (
            <div key={row} className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-2">
                <Skeleton className="h-4 w-36 max-w-full" />
                <Skeleton className="h-3 w-32" />
              </div>
              <div className="flex gap-2">
                <Skeleton className="h-6 w-28 rounded-full" />
                <Skeleton className="h-6 w-28 rounded-full" />
              </div>
            </div>
          ))}
        </Card>

        <SectionTableLoadingSkeleton />
      </div>
    </div>
  );
}

export function NotFoundCard({ label }: { label: string }) {
  return (
    <Card className="py-10 text-center">
      <p className="text-sm font-semibold text-slate-900">{label}</p>
    </Card>
  );
}
