import type { FulfillmentDTO, OrderDTO } from "@zay/types";
import { Button, Card, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  Mail,
  MapPin,
  Package,
  Truck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { formatStorePrice } from "@/shared/lib/format";

const PROGRESS_STEPS = [
  { key: "confirmed", label: "Confirmed" },
  { key: "preparing", label: "Preparing" },
  { key: "shipped", label: "Shipped" },
  { key: "delivered", label: "Delivered" },
] as const;

function getProgressStepIndex(order: OrderDTO): number {
  const activeFulfillments = (order.fulfillments ?? []).filter((f) => f.status !== "canceled");

  if (
    activeFulfillments.some((f) => f.status === "delivered") ||
    order.fulfillmentStatus === "delivered" ||
    order.fulfillmentStatus === "partially_delivered"
  ) {
    return 3;
  }

  if (
    activeFulfillments.some((f) => f.status === "shipped") ||
    order.fulfillmentStatus === "shipped" ||
    order.fulfillmentStatus === "partially_shipped"
  ) {
    return 2;
  }

  if (
    activeFulfillments.length > 0 ||
    order.fulfillmentStatus === "fulfilled" ||
    order.fulfillmentStatus === "partially_fulfilled"
  ) {
    return 1;
  }

  return 0;
}

function formatOrderDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getInitials(title: string): string {
  const words = title.trim().split(/\s+/);

  if (words.length >= 2) {
    return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase();
  }

  return title.slice(0, 2).toUpperCase();
}

function formatAddressLines(order: OrderDTO): string[] {
  const addr = order.shippingAddress;

  if (!addr) {
    return [];
  }

  const lines: string[] = [];
  const fullName = [addr.firstName, addr.lastName].filter(Boolean).join(" ").trim();

  if (fullName) {
    lines.push(fullName);
  }

  if (addr.address1) {
    lines.push(addr.address1);
  }

  if (addr.address2) {
    lines.push(addr.address2);
  }

  const locality = [addr.city, addr.province, addr.postalCode].filter(Boolean).join(", ");

  if (locality) {
    lines.push(locality);
  }

  if (addr.countryCode) {
    lines.push(addr.countryCode.toUpperCase());
  }

  if (addr.phone) {
    lines.push(addr.phone);
  }

  return lines;
}

function getProgressStepLabelClass(isCurrent: boolean, completed: boolean): string {
  if (isCurrent) {
    return "truncate text-[11px] font-semibold text-neutral-950 sm:text-xs";
  }

  if (completed) {
    return "truncate text-[11px] font-medium text-neutral-700 sm:text-xs";
  }

  return "truncate text-[11px] font-medium text-neutral-400 sm:text-xs";
}

function formatFulfillmentTimestamp(ful: FulfillmentDTO): string {
  if (ful.deliveredAt) {
    return `Delivered ${formatOrderDate(ful.deliveredAt)}`;
  }

  if (ful.shippedAt) {
    return `Shipped ${formatOrderDate(ful.shippedAt)}`;
  }

  return `Created ${formatOrderDate(ful.createdAt)}`;
}

export function OrderConfirmationCard({ order }: { order: OrderDTO }) {
  const isCanceled = order.status === "canceled";
  const activeStep = getProgressStepIndex(order);
  const addressLines = formatAddressLines(order);
  const activeFulfillments: FulfillmentDTO[] = (order.fulfillments ?? []).filter(
    (f) => f.status !== "canceled",
  );
  const totalItemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const refundedTotal = (order.paymentCollections ?? []).reduce(
    (sum, col) => sum + col.refundedAmount,
    0,
  );
  const netTotal = Math.max(0, order.total - refundedTotal);

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-12">
      <div className="space-y-6">
        <Link
          href="/account"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 transition hover:text-neutral-950"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to orders
        </Link>

        <Card className="space-y-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5 sm:gap-4">
              <div
                className={
                  isCanceled
                    ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600"
                    : "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"
                }
              >
                {isCanceled ? (
                  <XCircle className="h-6 w-6" />
                ) : (
                  <CheckCircle2 className="h-6 w-6" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl">
                  Order {formatOrderNumber(order.displayId)}
                </h1>
                <p className="mt-1 text-xs text-neutral-500">
                  Placed on {formatOrderDate(order.createdAt)}
                  {order.email ? ` · Confirmation sent to ${order.email}` : ""}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
              <StatusBadge status={order.paymentStatus} />
              <span className="hidden text-neutral-300 sm:inline" aria-hidden="true">
                ·
              </span>
              <StatusBadge status={order.fulfillmentStatus} />
            </div>
          </div>

          {!isCanceled && (
            <div className="border-t border-neutral-100 pt-5">
              <ol className="grid grid-cols-4 gap-2 sm:gap-4" aria-label="Order progress">
                {PROGRESS_STEPS.map((step, idx) => {
                  const completed = idx <= activeStep;
                  const isCurrent = idx === activeStep;

                  return (
                    <li key={step.key} className="space-y-2">
                      <div
                        className={
                          completed
                            ? "h-1.5 w-full rounded-full bg-neutral-950 transition-colors"
                            : "h-1.5 w-full rounded-full bg-neutral-200 transition-colors"
                        }
                      />
                      <div className="flex items-center gap-1.5">
                        <span
                          className={
                            completed
                              ? "hidden h-4 w-4 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-white sm:inline-flex"
                              : "hidden h-4 w-4 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[10px] font-semibold text-neutral-400 sm:inline-flex"
                          }
                        >
                          {completed ? <Check className="h-2.5 w-2.5" /> : idx + 1}
                        </span>
                        <span className={getProgressStepLabelClass(isCurrent, completed)}>
                          {step.label}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </Card>

        <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="space-y-6 lg:col-span-7">
            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-neutral-500" />
                  <h2 className="text-sm font-semibold text-neutral-950">Items ordered</h2>
                </div>
                <span className="text-xs text-neutral-500">
                  {totalItemCount} {totalItemCount === 1 ? "item" : "items"}
                </span>
              </div>

              <div className="divide-y divide-neutral-100 border-t border-neutral-100">
                {order.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-3 py-3.5 sm:items-center sm:gap-4"
                  >
                    <div className="flex h-12 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-xs font-semibold text-neutral-600 sm:h-14 sm:w-12">
                      {getInitials(item.title)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-neutral-950">{item.title}</p>
                      <p className="mt-0.5 text-xs text-neutral-500">
                        {item.variantTitle ?? "Standard"} · Qty {item.quantity}
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-neutral-400 sm:hidden">
                        {formatStorePrice(item.unitPrice, order.currencyCode)} each
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold tabular-nums text-neutral-950">
                        {formatStorePrice(item.subtotal, order.currencyCode)}
                      </p>
                      <p className="mt-0.5 hidden text-[11px] tabular-nums text-neutral-400 sm:block">
                        {formatStorePrice(item.unitPrice, order.currencyCode)} each
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="space-y-5">
              <h2 className="text-sm font-semibold text-neutral-950">
                Delivery &amp; order details
              </h2>

              <div className="grid grid-cols-1 gap-5 border-t border-neutral-100 pt-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
                    <MapPin className="h-3.5 w-3.5 text-neutral-400" />
                    Shipping address
                  </p>
                  {addressLines.length > 0 ? (
                    <div className="space-y-0.5 text-xs leading-relaxed text-neutral-600">
                      {addressLines.map((line) => (
                        <p key={line}>{line}</p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-neutral-400">No shipping address recorded</p>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
                      <Mail className="h-3.5 w-3.5 text-neutral-400" />
                      Contact
                    </p>
                    <p className="break-all text-xs text-neutral-600">
                      {order.email ?? "Guest checkout"}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
                      <CreditCard className="h-3.5 w-3.5 text-neutral-400" />
                      Reference
                    </p>
                    <p className="break-all font-mono text-[11px] text-neutral-500">{order.id}</p>
                  </div>
                </div>
              </div>

              {activeFulfillments.length > 0 && (
                <div className="space-y-2.5 border-t border-neutral-100 pt-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
                    <Truck className="h-3.5 w-3.5 text-neutral-400" />
                    Shipments
                  </p>
                  <div className="space-y-2">
                    {activeFulfillments.map((ful) => (
                      <div
                        key={ful.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-neutral-50 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-neutral-900">
                            {ful.trackingNumber
                              ? `Tracking #${ful.trackingNumber}`
                              : `Shipment via ${ful.providerId}`}
                          </p>
                          <p className="text-[11px] text-neutral-500">
                            {formatFulfillmentTimestamp(ful)}
                          </p>
                        </div>
                        <StatusBadge status={ful.status} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          <div className="lg:sticky lg:top-24 lg:col-span-5">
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
                <Link href="/#catalog" className="block w-full">
                  <Button size="lg" className="w-full">
                    Continue shopping
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/account" className="block w-full">
                  <Button size="lg" variant="secondary" className="w-full">
                    View my orders
                  </Button>
                </Link>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </main>
  );
}
