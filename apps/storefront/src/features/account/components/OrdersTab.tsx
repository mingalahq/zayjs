"use client";

import type { OrderDTO } from "@zay/types";
import { Button, Card, EmptyState, Skeleton, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { ArrowRight, Package } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ORDERS_PAGE_SIZE } from "@/shared/constants/pagination";
import { formatStorePrice } from "@/shared/lib/format";

export function OrdersTab({ orders, isLoading }: { orders: OrderDTO[]; isLoading: boolean }) {
  const [visibleCount, setVisibleCount] = useState(ORDERS_PAGE_SIZE);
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
              <Link href="/#catalog">
                <Button>Browse catalog</Button>
              </Link>
            }
          />
        </Card>
      );
    }

    const visibleOrders = orders.slice(0, visibleCount);
    const hasMore = visibleCount < orders.length;

    return (
      <div className="space-y-4">
        <div className="space-y-3">
          {visibleOrders.map((order) => (
          <Card key={order.id} className="flex flex-col gap-3.5 p-4 sm:p-5">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-neutral-700">
                <Package className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                  <p className="text-sm font-semibold text-neutral-950">
                    Order {formatOrderNumber(order.displayId)}
                  </p>
                  <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                    <StatusBadge status={order.paymentStatus} />
                    <span className="hidden text-neutral-300 sm:inline" aria-hidden="true">
                      ·
                    </span>
                    <StatusBadge status={order.fulfillmentStatus} />
                  </div>
                </div>
                <p className="mt-1.5 text-xs text-neutral-500 sm:mt-1">
                  {order.items.length} item(s) · {new Date(order.createdAt).toLocaleDateString()}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-neutral-200/80 pt-3.5">
              <span className="text-sm font-semibold tabular-nums text-neutral-950">
                {formatStorePrice(order.total, order.currencyCode)}
              </span>
              <Link href={`/orders/${order.id}`} className="shrink-0">
                <Button size="sm" variant="secondary">
                  Details
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          </Card>
          ))}
        </div>

        {hasMore && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setVisibleCount((prev) => prev + ORDERS_PAGE_SIZE)}
            >
              Load more orders
            </Button>
            <p className="text-xs tabular-nums text-neutral-500">
              Showing {visibleOrders.length} of {orders.length} orders
            </p>
          </div>
        )}
      </div>
    );
  }

  return <section className="space-y-4">{renderOrdersContent()}</section>;
}
