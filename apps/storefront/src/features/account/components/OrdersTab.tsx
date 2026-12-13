"use client";

import type { OrderDTO } from "@zay/types";
import { Button, Card, EmptyState, Skeleton, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { ArrowRight, Package } from "lucide-react";
import Link from "next/link";
import { formatStorePrice } from "@/shared/lib/format";

export function OrdersTab({ orders, isLoading }: { orders: OrderDTO[]; isLoading: boolean }) {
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

    return (
      <div className="space-y-3">
        {orders.map((order) => (
          <Card
            key={order.id}
            className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-neutral-700">
                <Package className="h-4 w-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-neutral-950">
                    Order {formatOrderNumber(order.displayId)}
                  </p>
                  <StatusBadge status={order.paymentStatus} />
                  <StatusBadge status={order.fulfillmentStatus} />
                </div>
                <p className="mt-0.5 text-xs text-neutral-500">
                  {order.items.length} item(s) · {new Date(order.createdAt).toLocaleDateString()}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <span className="text-sm font-semibold tabular-nums text-neutral-950">
                {formatStorePrice(order.total, order.currencyCode)}
              </span>
              <Link href={`/orders/${order.id}`}>
                <Button size="sm" variant="secondary">
                  Details
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          </Card>
        ))}
      </div>
    );
  }

  return <section className="space-y-4">{renderOrdersContent()}</section>;
}
