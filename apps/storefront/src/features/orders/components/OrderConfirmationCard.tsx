import {
  IconCircleCheck as CheckCircle2,
  IconCreditCard as CreditCard,
  IconMail as Mail,
  IconMapPin as MapPin,
  IconPackage as Package,
  IconTruck as Truck,
  IconCircleX as XCircle,
} from "@tabler/icons-react";
import type { FulfillmentDTO, OrderDTO } from "@zay/types";
import { Card, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { TruncatedText } from "@/shared/components/TruncatedText";
import { ZayBreadcrumbs } from "@/shared/components/ZayBreadcrumbs";
import { ROUTES } from "@/shared/constants/routes";
import { formatAddressLines, formatStorePrice, getInitials } from "@/shared/lib/format";
import { OrderProgressBar } from "./OrderProgressBar";
import { OrderSummarySidebar } from "./OrderSummarySidebar";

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
  const addressLines = formatAddressLines(order.shippingAddress);
  const activeFulfillments: FulfillmentDTO[] = (order.fulfillments ?? []).filter(
    (f) => f.status !== "canceled",
  );
  const totalItemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-12">
      <ZayBreadcrumbs
        className="mb-6"
        items={[
          { label: "Shop", href: ROUTES.catalog },
          { label: "Account", href: ROUTES.account },
          { label: `Order ${formatOrderNumber(order.displayId)}` },
        ]}
      />
      <div className="space-y-6">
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
                <p className="mt-1 break-words text-xs text-neutral-500">
                  Placed on {formatOrderDate(order.createdAt)}
                  {order.email ? (
                    <>
                      {" · Confirmation sent to "}
                      <span className="break-all">{order.email}</span>
                    </>
                  ) : (
                    ""
                  )}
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

          {!isCanceled && <OrderProgressBar order={order} />}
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
                      <TruncatedText className="text-sm font-medium text-neutral-950">
                        {item.title}
                      </TruncatedText>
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
                          <p className="break-all font-medium text-neutral-900">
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

          <OrderSummarySidebar order={order} />
        </div>
      </div>
    </main>
  );
}
