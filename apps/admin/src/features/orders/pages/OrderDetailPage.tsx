import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { FulfillmentDTO } from "@zay/types";
import { Badge, Button, Card, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import {
  ArrowLeft,
  CheckCircle2,
  PackageCheck,
  RotateCcw,
  Send,
  Truck,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import { FulfillmentDrawer } from "../components/FulfillmentDrawer";
import { OrderTimelineCard } from "../components/OrderTimelineCard";
import { RefundDrawer } from "../components/RefundDrawer";
import { ShipFulfillmentModal } from "../components/ShipFulfillmentModal";
import { useOrderActions, useOrderDetail, useOrderEvents } from "../hooks/useOrders";

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const canWrite = useCanPermission("orders:write");
  const canFulfill = useCanPermission("fulfillment:write");

  const [refundOpen, setRefundOpen] = useState(false);
  const [fulfillOpen, setFulfillOpen] = useState(false);
  const [shippingTarget, setShippingTarget] = useState<FulfillmentDTO | null>(null);
  const [cancelOrderOpen, setCancelOrderOpen] = useState(false);
  const [cancelShipmentTarget, setCancelShipmentTarget] = useState<FulfillmentDTO | null>(null);

  const { data, isLoading, error, refetch } = useOrderDetail(id);
  const eventsQuery = useOrderEvents(id);
  const {
    captureMutation,
    refundMutation,
    fulfillMutation,
    shipFulfillmentMutation,
    deliverFulfillmentMutation,
    cancelFulfillmentMutation,
    addNoteMutation,
    cancelMutation,
  } = useOrderActions(id ?? "");

  const order = data?.order;
  const unfulfilledItems = useMemo(
    () => (order?.items ?? []).filter((item) => item.quantity - item.fulfilledQuantity > 0),
    [order?.items],
  );

  if (isLoading) return <DetailLoadingSkeleton />;
  if (error) return <QueryErrorCard error={error} onRetry={() => void refetch()} />;

  if (!order) {
    return <NotFoundCard label="Order not found." backTo="/orders" backLabel="Back to Orders" />;
  }

  const fulfillments = order.fulfillments ?? [];
  const paymentCollections = order.paymentCollections ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/orders"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Orders
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-slate-900">
              Order {formatOrderNumber(order.displayId)}
            </h1>
            <StatusBadge status={order.status} />
            <StatusBadge status={order.paymentStatus} />
            <StatusBadge status={order.fulfillmentStatus} />
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            {order.id} · Placed {formatDateTime(order.createdAt)}
          </p>
        </div>

        {canWrite && order.status !== "canceled" && (
          <Button
            variant="secondary"
            disabled={cancelMutation.isPending}
            onClick={() => setCancelOrderOpen(true)}
          >
            <XCircle className="h-4 w-4 text-rose-500" />
            Cancel Order
          </Button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <PluginSlot name="order.details.before" context={{ orderId: order.id, order }} />

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Summary</h2>
            <div className="divide-y divide-slate-100">
              {order.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between py-3 text-sm">
                  <div>
                    <p className="font-medium text-slate-900">{item.title}</p>
                    <p className="text-xs text-slate-500">
                      {item.variantTitle ?? "Standard"} {item.sku ? `· ${item.sku}` : ""} ·
                      Fulfilled {item.fulfilledQuantity}/{item.quantity}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500">
                      {formatMinorAmount(item.unitPrice, order.currencyCode)} × {item.quantity}
                    </p>
                    <p className="font-semibold text-slate-900">
                      {formatMinorAmount(item.subtotal, order.currencyCode)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatMinorAmount(order.subtotal, order.currencyCode)}</span>
              </div>
              {order.discountTotal > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span>-{formatMinorAmount(order.discountTotal, order.currencyCode)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Shipping</span>
                <span>{formatMinorAmount(order.shippingTotal, order.currencyCode)}</span>
              </div>
              <div className="flex justify-between">
                <span>Tax</span>
                <span>{formatMinorAmount(order.taxTotal, order.currencyCode)}</span>
              </div>
              <div className="flex justify-between pt-2 text-sm font-semibold text-slate-900">
                <span>Total</span>
                <span>{formatMinorAmount(order.total, order.currencyCode)}</span>
              </div>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Payments</h2>
                <StatusBadge status={order.paymentStatus} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && order.paymentStatus === "authorized" && (
                  <Button
                    size="sm"
                    disabled={captureMutation.isPending}
                    onClick={() => captureMutation.mutate()}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Capture Payment
                  </Button>
                )}
                {canWrite &&
                  (order.paymentStatus === "captured" ||
                    order.paymentStatus === "partially_refunded") && (
                    <Button size="sm" variant="secondary" onClick={() => setRefundOpen(true)}>
                      <RotateCcw className="h-3.5 w-3.5" />
                      Refund
                    </Button>
                  )}
              </div>
            </div>

            {paymentCollections.map((col) => (
              <div key={col.id} className="space-y-2 rounded-xl bg-slate-50 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-slate-600">{col.id}</span>
                  <span className="font-semibold text-slate-900">
                    Captured: {formatMinorAmount(col.capturedAmount, col.currencyCode)} /{" "}
                    {formatMinorAmount(col.amount, col.currencyCode)}
                  </span>
                </div>
                {col.payments.map((p) => (
                  <div key={p.id} className="space-y-1 border-t border-slate-200/70 pt-2">
                    <div className="flex justify-between text-slate-600">
                      <span>
                        Provider: <strong>{p.providerId}</strong> ({p.externalTransactionId})
                      </span>
                      <span>Refunded: {formatMinorAmount(p.refundedAmount, p.currencyCode)}</span>
                    </div>
                    {p.refunds.map((r) => (
                      <div key={r.id} className="flex justify-between text-rose-700">
                        <span>Refund ({r.reason ?? "No reason"})</span>
                        <span>-{formatMinorAmount(r.amount, p.currencyCode)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Fulfillments</h2>
                <StatusBadge status={order.fulfillmentStatus} />
              </div>
              {canFulfill && unfulfilledItems.length > 0 && order.status !== "canceled" && (
                <Button size="sm" variant="secondary" onClick={() => setFulfillOpen(true)}>
                  <Truck className="h-3.5 w-3.5" />
                  Create Shipment
                </Button>
              )}
            </div>

            {fulfillments.length === 0 ? (
              <p className="text-xs text-slate-400">No shipments created yet.</p>
            ) : (
              <div className="space-y-2.5">
                {fulfillments.map((ful) => {
                  const isCanceled = ful.status === "canceled";
                  const isDelivered = ful.status === "delivered";
                  const isShipped = ful.status === "shipped";
                  return (
                    <div
                      key={ful.id}
                      className="space-y-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <PackageCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                          <div>
                            <p className="font-mono font-semibold text-slate-900">
                              {ful.trackingNumber ?? ful.id}
                            </p>
                            <p className="text-slate-500">
                              Provider: {ful.providerId} · {ful.items.length} item line(s)
                              {ful.shippedAt ? ` · Shipped ${formatDateTime(ful.shippedAt)}` : ""}
                              {ful.deliveredAt
                                ? ` · Delivered ${formatDateTime(ful.deliveredAt)}`
                                : ""}
                            </p>
                          </div>
                        </div>
                        <StatusBadge status={ful.status} />
                      </div>

                      {canFulfill && !isCanceled && !isDelivered && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/60 pt-2.5">
                          {!isShipped && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={shipFulfillmentMutation.isPending}
                              onClick={() => setShippingTarget(ful)}
                            >
                              <Send className="h-3.5 w-3.5" />
                              Mark Shipped
                            </Button>
                          )}
                          <Button
                            size="sm"
                            disabled={deliverFulfillmentMutation.isPending}
                            onClick={() => deliverFulfillmentMutation.mutate(ful.id)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark Delivered
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={cancelFulfillmentMutation.isPending}
                            onClick={() => setCancelShipmentTarget(ful)}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <PluginSlot name="order.details.after" context={{ orderId: order.id, order }} />
        </div>

        <div className="space-y-6">
          <PluginSlot name="order.details.side.before" context={{ orderId: order.id, order }} />

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Customer</h2>
            <p className="text-sm text-slate-700">{order.email ?? "Guest Checkout"}</p>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="neutral">Currency: {order.currencyCode.toUpperCase()}</Badge>
              <Badge variant="accent">Region: {order.regionId.slice(0, 12)}...</Badge>
            </div>
          </Card>

          <Card className="space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Shipping Address</h2>
            {order.shippingAddress ? (
              <div className="text-xs leading-relaxed text-slate-600">
                <p>{order.shippingAddress.address1}</p>
                {order.shippingAddress.address2 && <p>{order.shippingAddress.address2}</p>}
                <p>
                  {order.shippingAddress.city}
                  {order.shippingAddress.postalCode ? `, ${order.shippingAddress.postalCode}` : ""}
                </p>
                <p className="uppercase">{order.shippingAddress.countryCode}</p>
              </div>
            ) : (
              <p className="text-xs text-slate-400">No shipping address recorded.</p>
            )}
          </Card>

          <OrderTimelineCard
            events={eventsQuery.data?.events ?? []}
            isLoading={eventsQuery.isLoading}
            canWrite={canWrite}
            isAddingNote={addNoteMutation.isPending}
            onAddNote={async (message) => {
              await addNoteMutation.mutateAsync(message);
            }}
          />

          <PluginSlot name="order.details.side.after" context={{ orderId: order.id, order }} />
        </div>
      </div>

      <RefundDrawer
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        order={order}
        isPending={refundMutation.isPending}
        onSubmitRefund={async (values) => {
          await refundMutation.mutateAsync(values);
        }}
      />

      <FulfillmentDrawer
        open={fulfillOpen}
        onClose={() => setFulfillOpen(false)}
        unfulfilledItems={unfulfilledItems}
        isPending={fulfillMutation.isPending}
        onCreateShipment={async (payload) => {
          await fulfillMutation.mutateAsync(payload);
        }}
      />

      <ShipFulfillmentModal
        fulfillment={shippingTarget}
        onClose={() => setShippingTarget(null)}
        isPending={shipFulfillmentMutation.isPending}
        onConfirm={async (trackingNumber) => {
          if (!shippingTarget) return;
          await shipFulfillmentMutation.mutateAsync({
            fulfillmentId: shippingTarget.id,
            trackingNumber,
          });
        }}
      />

      <ConfirmDialog
        open={cancelOrderOpen}
        onClose={() => setCancelOrderOpen(false)}
        title={`Cancel Order ${formatOrderNumber(order.displayId)}`}
        description="Canceling this order releases inventory reservations and marks the order as canceled. This action cannot be undone."
        confirmLabel="Cancel Order"
        loading={cancelMutation.isPending}
        onConfirm={async () => {
          try {
            await cancelMutation.mutateAsync();
            setCancelOrderOpen(false);
          } catch {
            // Handled by mutation onError toast
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(cancelShipmentTarget)}
        onClose={() => setCancelShipmentTarget(null)}
        title="Cancel Shipment"
        description="Cancel this fulfillment shipment and return its items to unfulfilled status?"
        confirmLabel="Cancel Shipment"
        loading={cancelFulfillmentMutation.isPending}
        onConfirm={async () => {
          if (!cancelShipmentTarget) return;
          try {
            await cancelFulfillmentMutation.mutateAsync(cancelShipmentTarget.id);
            setCancelShipmentTarget(null);
          } catch {
            // Handled by mutation onError toast
          }
        }}
      />
    </div>
  );
}
