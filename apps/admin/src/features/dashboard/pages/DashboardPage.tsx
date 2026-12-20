import { IconArrowRight as ArrowRight } from "@tabler/icons-react";
import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { OrderDTO } from "@zay/types";
import { Card, PageHeader, Skeleton, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { Link } from "react-router-dom";
import { OnboardingChecklistCard } from "@/features/onboarding/components/OnboardingChecklistCard";
import { isStoreOnboardingCompleted } from "@/features/onboarding/constants/onboarding.constants";
import { useStoreSettings } from "@/features/settings/hooks/useSettings";
import { QueryErrorCard } from "@/shared/components/QueryState";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import { useDashboardData } from "../hooks/useDashboard";

function formatOrderTotalsByCurrency(orders: OrderDTO[], defaultCurrency: string): string {
  if (orders.length === 0) {
    return formatMinorAmount(0, defaultCurrency);
  }

  const totalsByCurrency = new Map<string, number>();

  for (const order of orders) {
    const code = order.currencyCode.toLowerCase();
    totalsByCurrency.set(code, (totalsByCurrency.get(code) ?? 0) + order.total);
  }

  const normalizedDefault = defaultCurrency.toLowerCase();
  const orderedCodes = Array.from(totalsByCurrency.keys()).sort((a, b) => {
    if (a === normalizedDefault) {
      return -1;
    }

    if (b === normalizedDefault) {
      return 1;
    }

    return a.localeCompare(b);
  });

  return orderedCodes
    .map((code) => formatMinorAmount(totalsByCurrency.get(code) ?? 0, code))
    .join(" · ");
}

export function DashboardPage() {
  const canOrders = useCanPermission("orders:read");
  const canProducts = useCanPermission("products:read");
  const canSettings = useCanPermission("settings:read");

  const { metaQuery, ordersQuery, productsQuery, regionsQuery, channelsQuery } = useDashboardData({
    canOrders,
    canProducts,
    canSettings,
  });
  const storeQuery = useStoreSettings({ enabled: canSettings });

  const defaultCurrency = storeQuery.data?.store?.defaultCurrencyCode ?? "usd";
  const orders = ordersQuery.data?.orders ?? [];
  const recentTotalsSummary = formatOrderTotalsByCurrency(orders, defaultCurrency);

  const checklistReady =
    canSettings &&
    !storeQuery.isLoading &&
    !regionsQuery.isLoading &&
    !productsQuery.isLoading &&
    !ordersQuery.isLoading;

  function renderRecentOrdersBody() {
    if (ordersQuery.isLoading) {
      return (
        <output
          className="block divide-y divide-slate-100"
          aria-busy="true"
          aria-label="Loading recent orders"
        >
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <div className="min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3 w-32" />
              </div>
              <div className="flex items-center gap-2 sm:shrink-0 sm:gap-3">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-4 w-20" />
              </div>
            </div>
          ))}
        </output>
      );
    }

    if (orders.length === 0) {
      return (
        <p className="py-6 text-center text-xs text-slate-400">
          No orders placed yet. Complete a checkout on the Storefront to see orders live.
        </p>
      );
    }

    return (
      <div className="divide-y divide-slate-100">
        {orders.map((order) => (
          <Link
            key={order.id}
            to={`/orders/${order.id}`}
            className="flex flex-col gap-2 py-3 text-sm transition hover:bg-slate-50/60 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-slate-900">
                {formatOrderNumber(order.displayId)} · {order.email ?? "Guest"}
              </p>
              <p className="text-xs text-slate-400">{formatDateTime(order.createdAt)}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 sm:shrink-0 sm:justify-end sm:gap-3">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <StatusBadge status={order.paymentStatus} />
                <StatusBadge status={order.fulfillmentStatus} />
              </div>
              <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">
                {formatMinorAmount(order.total, order.currencyCode)}
              </span>
            </div>
          </Link>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" description="Store overview and recent activity." />

      <PluginSlot name="dashboard.before" className="space-y-4" />

      {checklistReady && (
        <OnboardingChecklistCard
          storeConfigured={Boolean(channelsQuery.data?.sales_channels.length)}
          onboardingCompleted={isStoreOnboardingCompleted(storeQuery.data?.store)}
          regionsCount={regionsQuery.data?.regions.length ?? 0}
          productsCount={productsQuery.data?.count ?? 0}
          ordersCount={ordersQuery.data?.count ?? 0}
        />
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {canOrders && (
          <Link to="/orders" className="group block">
            <Card className="h-full transition hover:border-slate-300 hover:shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">Orders</p>
                <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
              </div>
              {ordersQuery.isLoading ? (
                <Skeleton className="mt-2 h-7 w-16" />
              ) : (
                <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                  {ordersQuery.data?.count ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs tabular-nums text-slate-500">
                Last {orders.length}: {recentTotalsSummary}
              </p>
            </Card>
          </Link>
        )}

        {canProducts && (
          <Link to="/products" className="group block">
            <Card className="h-full transition hover:border-slate-300 hover:shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">Products</p>
                <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
              </div>
              {productsQuery.isLoading ? (
                <Skeleton className="mt-2 h-7 w-16" />
              ) : (
                <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                  {productsQuery.data?.count ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs text-slate-500">
                {channelsQuery.data?.sales_channels.length ?? 0} sales channel(s)
              </p>
            </Card>
          </Link>
        )}

        {canSettings && (
          <Link to="/settings/regions" className="group block">
            <Card className="h-full transition hover:border-slate-300 hover:shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">Regions</p>
                <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
              </div>
              {regionsQuery.isLoading ? (
                <Skeleton className="mt-2 h-7 w-16" />
              ) : (
                <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                  {regionsQuery.data?.regions.length ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs text-slate-500">Multi-currency &amp; tax rules</p>
            </Card>
          </Link>
        )}

        {canSettings && (
          <Card>
            <p className="text-xs font-medium text-slate-500">Module Links</p>
            {metaQuery.isLoading ? (
              <Skeleton className="mt-2 h-7 w-16" />
            ) : (
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                {metaQuery.data?.links.length ?? 0}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              {metaQuery.data?.plugins.length ?? 0} external plugin(s)
            </p>
          </Card>
        )}
      </div>

      {canOrders &&
        (ordersQuery.error ? (
          <QueryErrorCard
            error={ordersQuery.error}
            onRetry={() => void ordersQuery.refetch()}
            title="Could not load recent orders"
          />
        ) : (
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Recent Orders</h2>
              <Link
                to="/orders"
                className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
              >
                View all
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {renderRecentOrdersBody()}
          </Card>
        ))}

      <PluginSlot name="dashboard.after" className="space-y-4" />
    </div>
  );
}
