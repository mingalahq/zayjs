"use client";

import { IconArrowRight as ArrowRight, IconPackage as Package } from "@tabler/icons-react";
import type { OrderDTO } from "@zay/types";
import { Button, Card, EmptyState, Skeleton, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import Link from "next/link";
import { ROUTES } from "@/shared/constants/routes";
import { formatStorePrice } from "@/shared/lib/format";

export interface OrdersTabProps {
  orders: OrderDTO[];
  totalCount: number;
  isLoading: boolean;
  hasMore: boolean;
  isFetchingMore: boolean;
  onLoadMore: () => void;
}

export function OrdersTab({
  orders,
  totalCount,
  isLoading,
  hasMore,
  isFetchingMore,
  onLoadMore,
}: OrdersTabProps) {
  function renderOrdersContent() {
    if (isLoading) {
      return (
        <Card className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Card>
      );
    }

    if (orders.length === 0) {
      return (
        <Card>
          <EmptyState
            title="No orders yet"
            description="Orders placed with your account appear here."
            action={
              <Button render={<Link href={ROUTES.catalog} />} nativeButton={false}>
                Browse catalog
              </Button>
            }
          />
        </Card>
      );
    }

    return (
      <div className="space-y-4">
        <div className="space-y-3">
          {orders.map((order) => (
            <article key={order.id}>
              <Card className="flex flex-col gap-3.5 p-4 sm:p-5">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-neutral-700">
                    <Package className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                      <h3 className="text-sm font-semibold text-neutral-950">
                        Order {formatOrderNumber(order.displayId)}
                      </h3>
                      <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                        <StatusBadge status={order.paymentStatus} />
                        <span className="hidden text-neutral-300 sm:inline" aria-hidden="true">
                          ·
                        </span>
                        <StatusBadge status={order.fulfillmentStatus} />
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs text-neutral-500 sm:mt-1">
                      {order.items.length} item(s) ·{" "}
                      {new Date(order.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-neutral-200/80 pt-3.5">
                  <span className="text-sm font-semibold tabular-nums text-neutral-950">
                    {formatStorePrice(order.total, order.currencyCode)}
                  </span>
                  <Button
                    render={<Link href={ROUTES.orderDetail(order.id)} />}
                    nativeButton={false}
                    size="sm"
                    variant="secondary"
                    className="shrink-0"
                  >
                    Details
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </Card>
            </article>
          ))}
        </div>

        {hasMore && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isFetchingMore}
              onClick={onLoadMore}
            >
              {isFetchingMore ? "Loading..." : "Load more orders"}
            </Button>
            <p className="text-xs tabular-nums text-neutral-500">
              Showing {orders.length} of {totalCount} orders
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      id="account-panel-orders"
      role="tabpanel"
      aria-labelledby="account-tab-orders"
      className="space-y-4"
    >
      <h2 className="sr-only">Order history</h2>
      {renderOrdersContent()}
    </section>
  );
}
