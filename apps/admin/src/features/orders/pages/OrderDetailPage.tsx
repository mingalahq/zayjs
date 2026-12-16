import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { FulfillmentDTO, OrderDTO, OrderReturnDTO } from "@zay/types";
import { Badge, Button, Card, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  PackageCheck,
  RotateCcw,
  Send,
  Truck,
  XCircle,
} from "lucide-react";
import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useStoreSettings } from "@/features/settings/hooks/useSettings";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { APP_NAME } from "@/shared/constants/brand";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import { FulfillmentDrawer } from "../components/FulfillmentDrawer";
import { OrderInvoiceDrawer } from "../components/OrderInvoiceDrawer";
import { OrderTimelineCard } from "../components/OrderTimelineCard";
import { ReceiveReturnModal } from "../components/ReceiveReturnModal";
import { RefundDrawer } from "../components/RefundDrawer";
import { computeReturnableLines, ReturnDrawer } from "../components/ReturnDrawer";
import { ShipFulfillmentModal } from "../components/ShipFulfillmentModal";
import {
  useOrderActions,
  useOrderDetail,
  useOrderEvents,
  useOrderStockLocations,
  useRefundReasons,
  useReturnReasons,
} from "../hooks/useOrders";

const NON_CANCELABLE_ORDER_STATUSES = new Set(["canceled", "completed", "archived"]);
const NON_CANCELABLE_PAYMENT_STATUSES = new Set(["captured", "partially_refunded", "refunded"]);
const CANCELABLE_FULFILLMENT_STATUSES = new Set(["not_fulfilled", "canceled"]);

function isOrderCancelable(order: OrderDTO): boolean {
  if (NON_CANCELABLE_ORDER_STATUSES.has(order.status)) {
    return false;
  }

  if (NON_CANCELABLE_PAYMENT_STATUSES.has(order.paymentStatus)) {
    return false;
  }

  if (!CANCELABLE_FULFILLMENT_STATUSES.has(order.fulfillmentStatus)) {
    return false;
  }

  return (order.fulfillments ?? []).every((ful) => ful.status === "canceled");
}

type OrderOverlay =
  | { kind: "invoice" }
  | { kind: "refund"; amount?: number; reason?: string }
  | { kind: "fulfill" }
  | { kind: "return" }
  | { kind: "receive-return"; orderReturn: OrderReturnDTO }
  | { kind: "ship"; fulfillment: FulfillmentDTO };

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const canWrite = useCanPermission("orders:write");
  const canFulfill = useCanPermission("fulfillment:write");
  const canSettings = useCanPermission("settings:read");
  const confirm = useConfirm();
  const overlay = useDisclosure<OrderOverlay>();

  const activeOverlay = overlay.data;
  const isInvoiceOpen = activeOverlay?.kind === "invoice";
  const isRefundOpen = activeOverlay?.kind === "refund";
  const isFulfillOpen = activeOverlay?.kind === "fulfill";
  const isReturnOpen = activeOverlay?.kind === "return";
  const receivingReturn =
    activeOverlay?.kind === "receive-return" ? activeOverlay.orderReturn : null;
  const shippingTarget = activeOverlay?.kind === "ship" ? activeOverlay.fulfillment : null;

  const { data, isLoading, error, refetch } = useOrderDetail(id);
  const storeQuery = useStoreSettings({ enabled: canSettings });
  const storeName = storeQuery.data?.store?.name?.trim() || APP_NAME;
  const eventsQuery = useOrderEvents(id);
  const stockLocationsQuery = useOrderStockLocations(Boolean(receivingReturn));
  const returnReasonsQuery = useReturnReasons(isReturnOpen);
  const refundReasonsQuery = useRefundReasons(isRefundOpen);
  const {
    captureMutation,
    refundMutation,
    fulfillMutation,
    shipFulfillmentMutation,
    deliverFulfillmentMutation,
    cancelFulfillmentMutation,
    addNoteMutation,
    cancelMutation,
    createReturnMutation,
    receiveReturnMutation,
    cancelReturnMutation,
  } = useOrderActions(id ?? "");

  const order = data?.order;
  const unfulfilledItems = useMemo(
    () => (order?.items ?? []).filter((item) => item.quantity - item.fulfilledQuantity > 0),
    [order?.items],
  );

  if (isLoading) {
    return <DetailLoadingSkeleton />;
  }

  if (error) {
    return <QueryErrorCard error={error} onRetry={() => void refetch()} />;
  }

  if (!order) {
    return <NotFoundCard label="Order not found." backTo="/orders" backLabel="Back to Orders" />;
  }

  const fulfillments = order.fulfillments ?? [];
  const returns = order.returns ?? [];
  const paymentCollections = order.paymentCollections ?? [];
  const capturedTotal = paymentCollections.reduce((sum, col) => sum + col.capturedAmount, 0);
  const refundedTotal = paymentCollections.reduce((sum, col) => sum + col.refundedAmount, 0);
  const remainingRefundable = Math.max(0, capturedTotal - refundedTotal);
  const netTotal = Math.max(0, order.total - refundedTotal);
  const returnableLines = computeReturnableLines(order);
  const canCancelOrder = canWrite && isOrderCancelable(order);
  const defaultWarehouseId = fulfillments.find((f) => f.locationId)?.locationId ?? null;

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

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => overlay.open({ kind: "invoice" })}
          >
            <FileText className="h-4 w-4" />
            View Invoice
          </Button>
          {canCancelOrder && (
            <Button
              variant="secondary"
              disabled={cancelMutation.isPending}
              onClick={() => {
                void confirm({
                  title: `Cancel Order ${formatOrderNumber(order.displayId)}`,
                  description:
                    "Canceling this order releases inventory reservations and marks the order as canceled. This action cannot be undone.",
                  confirmLabel: "Cancel Order",
                  onConfirm: async () => {
                    await cancelMutation.mutateAsync();
                  },
                });
              }}
            >
              <XCircle className="h-4 w-4 text-rose-500" />
              Cancel Order
            </Button>
          )}
        </div>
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
              {refundedTotal > 0 && (
                <>
                  <div className="flex justify-between text-rose-700">
                    <span>Refunded</span>
                    <span>-{formatMinorAmount(refundedTotal, order.currencyCode)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-semibold text-slate-900">
                    <span>Net Total</span>
                    <span>{formatMinorAmount(netTotal, order.currencyCode)}</span>
                  </div>
                </>
              )}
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
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => overlay.open({ kind: "refund" })}
                    >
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
                <Button
                  size="sm"
                  variant={order.paymentStatus === "captured" ? "primary" : "secondary"}
                  onClick={() => overlay.open({ kind: "fulfill" })}
                >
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
                      </div>

                      {canFulfill && !isCanceled && !isDelivered && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/60 pt-2.5">
                          {!isShipped ? (
                            <Button
                              size="sm"
                              disabled={shipFulfillmentMutation.isPending}
                              onClick={() => overlay.open({ kind: "ship", fulfillment: ful })}
                            >
                              <Send className="h-3.5 w-3.5" />
                              Mark Shipped
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              disabled={deliverFulfillmentMutation.isPending}
                              onClick={() => deliverFulfillmentMutation.mutate(ful.id)}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Mark Delivered
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={cancelFulfillmentMutation.isPending}
                            onClick={() => {
                              void confirm({
                                title: "Cancel Shipment",
                                description:
                                  "Cancel this fulfillment shipment and return its items to unfulfilled status?",
                                confirmLabel: "Cancel Shipment",
                                onConfirm: async () => {
                                  await cancelFulfillmentMutation.mutateAsync(ful.id);
                                },
                              });
                            }}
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

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Returns</h2>
                <Badge variant="neutral">{returns.length}</Badge>
              </div>
              {canWrite && returnableLines.length > 0 && order.status !== "canceled" && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => overlay.open({ kind: "return" })}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Create Return
                </Button>
              )}
            </div>

            {returns.length === 0 ? (
              <p className="text-xs text-slate-400">
                No returns requested. Fulfilled items can be returned and optionally restocked here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {returns.map((ret) => {
                  const isRequested = ret.status === "requested";
                  const isReceived = ret.status === "received";
                  const itemCount = ret.items.reduce((sum, item) => sum + item.quantity, 0);
                  const suggestedRefund = Math.min(ret.refundAmount, remainingRefundable);

                  return (
                    <div
                      key={ret.id}
                      className="space-y-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono font-semibold text-slate-900">{ret.id}</p>
                          <p className="text-slate-500">
                            {itemCount} unit(s) · Value{" "}
                            {formatMinorAmount(ret.refundAmount, order.currencyCode)}
                            {ret.reason ? ` · ${ret.reason}` : ""}
                          </p>
                        </div>
                        <StatusBadge status={ret.status} />
                      </div>

                      {canWrite && isRequested && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/60 pt-2.5">
                          <Button
                            size="sm"
                            disabled={receiveReturnMutation.isPending}
                            onClick={() =>
                              overlay.open({ kind: "receive-return", orderReturn: ret })
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Receive & Restock
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={cancelReturnMutation.isPending}
                            onClick={() => {
                              void confirm({
                                title: "Cancel Return Request",
                                description:
                                  "Cancel this pending return request? No stock or payment changes will be made.",
                                confirmLabel: "Cancel Return",
                                onConfirm: async () => {
                                  await cancelReturnMutation.mutateAsync(ret.id);
                                },
                              });
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}

                      {canWrite && isReceived && suggestedRefund > 0 && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/60 pt-2.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              overlay.open({
                                kind: "refund",
                                amount: suggestedRefund,
                                reason: ret.reason || `Return ${ret.id}`,
                              })
                            }
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Refund Returned Items (
                            {formatMinorAmount(suggestedRefund, order.currencyCode)})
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
        open={isRefundOpen}
        onClose={overlay.close}
        order={order}
        isPending={refundMutation.isPending}
        initialAmount={activeOverlay?.kind === "refund" ? activeOverlay.amount : undefined}
        initialReason={activeOverlay?.kind === "refund" ? activeOverlay.reason : undefined}
        maxRefundable={remainingRefundable}
        refundReasons={refundReasonsQuery.data?.refund_reasons ?? []}
        onSubmitRefund={async (values) => {
          await refundMutation.mutateAsync(values);
        }}
      />

      <ReturnDrawer
        open={isReturnOpen}
        onClose={overlay.close}
        order={order}
        returnableLines={returnableLines}
        returnReasons={returnReasonsQuery.data?.return_reasons ?? []}
        isPending={createReturnMutation.isPending}
        onSubmitReturn={async (payload) => {
          await createReturnMutation.mutateAsync(payload);
        }}
      />

      <ReceiveReturnModal
        orderReturn={receivingReturn}
        locations={stockLocationsQuery.data?.stock_locations ?? []}
        defaultLocationId={defaultWarehouseId}
        onClose={overlay.close}
        isPending={receiveReturnMutation.isPending}
        onConfirm={async (payload) => {
          if (!receivingReturn) {
            return;
          }

          await receiveReturnMutation.mutateAsync({
            returnId: receivingReturn.id,
            ...payload,
          });
        }}
      />

      <FulfillmentDrawer
        open={isFulfillOpen}
        onClose={overlay.close}
        unfulfilledItems={unfulfilledItems}
        isPending={fulfillMutation.isPending}
        onCreateShipment={async (payload) => {
          await fulfillMutation.mutateAsync(payload);
        }}
      />

      <OrderInvoiceDrawer
        open={isInvoiceOpen}
        onClose={overlay.close}
        order={order}
        storeName={storeName}
      />

      <ShipFulfillmentModal
        fulfillment={shippingTarget}
        onClose={overlay.close}
        isPending={shipFulfillmentMutation.isPending}
        onConfirm={async (trackingNumber) => {
          if (!shippingTarget) {
            return;
          }

          await shipFulfillmentMutation.mutateAsync({
            fulfillmentId: shippingTarget.id,
            trackingNumber,
          });
        }}
      />
    </div>
  );
}
