import {
  IconAlertCircle as AlertCircle,
  IconRefresh as RefreshCw,
  IconShieldExclamation as ShieldAlert,
} from "@tabler/icons-react";
import { Button, Card, Skeleton } from "@zay/ui";
import { Link } from "react-router-dom";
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

export function DetailLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-8 w-64" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="space-y-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </Card>
        </div>
        <Card className="space-y-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-24 w-full" />
        </Card>
      </div>
    </div>
  );
}

export function NotFoundCard({
  label,
  backTo,
  backLabel,
}: {
  label: string;
  backTo: string;
  backLabel: string;
}) {
  return (
    <Card className="py-10 text-center">
      <p className="text-sm font-semibold text-slate-900">{label}</p>
      <Link
        to={backTo}
        className="mt-3 inline-block text-xs font-medium text-indigo-600 hover:underline"
      >
        ← {backLabel}
      </Link>
    </Card>
  );
}
