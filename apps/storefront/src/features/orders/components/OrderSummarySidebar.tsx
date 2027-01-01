import { IconArrowRight as ArrowRight } from "@tabler/icons-react";
import type { OrderDTO } from "@zay/types";
import { Button, Card } from "@zay/ui";
import Link from "next/link";
import { ROUTES } from "@/shared/constants/routes";
import { formatStorePrice } from "@/shared/lib/format";
import { DownloadVoucherButton } from "./DownloadVoucherButton";

export function OrderSummarySidebar({ order }: { order: OrderDTO }) {
  const refundedTotal = (order.paymentCollections ?? []).reduce(
    (sum, col) => sum + col.refundedAmount,
    0,
  );
  const netTotal = Math.max(0, order.total - refundedTotal);

  return (
    <aside aria-label="Order summary" className="lg:sticky lg:top-24 lg:col-span-5">
      <Card className="space-y-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-neutral-950">Order summary</h2>
          <span className="text-xs font-medium uppercase text-neutral-400">
            {order.currencyCode}
          </span>
        </div>

        <div className="space-y-2.5 border-t border-neutral-100 pt-4 text-xs text-neutral-600">
          <div className="flex items-center justify-between gap-3">
            <span>Subtotal</span>
            <span className="font-medium tabular-nums text-neutral-900">
              {formatStorePrice(order.subtotal, order.currencyCode)}
            </span>
          </div>

          {order.discountTotal > 0 && (
            <div className="flex items-center justify-between gap-3 text-emerald-700">
              <span>Discount</span>
              <span className="font-medium tabular-nums">
                -{formatStorePrice(order.discountTotal, order.currencyCode)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span>Shipping</span>
            <span className="font-medium tabular-nums text-neutral-900">
              {order.shippingTotal === 0
                ? "Free"
                : formatStorePrice(order.shippingTotal, order.currencyCode)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span>Tax</span>
            <span className="font-medium tabular-nums text-neutral-900">
              {formatStorePrice(order.taxTotal, order.currencyCode)}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-3 border-t border-neutral-100 pt-3.5 text-base font-semibold text-neutral-950">
            <span>Total</span>
            <span className="tabular-nums">
              {formatStorePrice(order.total, order.currencyCode)}
            </span>
          </div>

          {refundedTotal > 0 && (
            <>
              <div className="flex items-center justify-between gap-3 text-rose-700">
                <span>Refunded</span>
                <span className="font-medium tabular-nums">
                  -{formatStorePrice(refundedTotal, order.currencyCode)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-neutral-100 pt-3 text-base font-semibold text-neutral-950">
                <span>Net total</span>
                <span className="tabular-nums">
                  {formatStorePrice(netTotal, order.currencyCode)}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="space-y-2.5 border-t border-neutral-100 pt-4">
          <Button
            render={<Link href={ROUTES.catalog} />}
            nativeButton={false}
            size="lg"
            className="w-full"
          >
            Continue shopping
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <DownloadVoucherButton order={order} />
          <Button
            render={<Link href={ROUTES.account} />}
            nativeButton={false}
            size="lg"
            variant="secondary"
            className="w-full"
          >
            View all orders
          </Button>
        </div>
      </Card>
    </aside>
  );
}
