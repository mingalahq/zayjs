import { IconFileText as FileText, IconCircleX as XCircle } from "@tabler/icons-react";
import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { FulfillmentDTO, OrderDTO, OrderReturnDTO } from "@zay/types";
import { Badge, Button, Card, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { useStoreSettings } from "@/features/settings/hooks/useSettings";
import { AuditLogSection } from "@/shared/components/AuditLogSection";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import {
  NotFoundCard,
  OrderDetailLoadingSkeleton,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { APP_NAME } from "@/shared/constants/brand";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import { FulfillmentDrawer } from "../components/FulfillmentDrawer";
import { OrderFulfillmentsCard } from "../components/OrderFulfillmentsCard";
import { OrderInvoiceDrawer } from "../components/OrderInvoiceDrawer";
import { OrderPaymentCard } from "../components/OrderPaymentCard";
import { OrderReturnsCard } from "../components/OrderReturnsCard";
import { OrderTimelineTable } from "../components/OrderTimelineTable";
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

function OrderSummaryCard({
  order,
  refundedTotal,
  netTotal,
}: {
  order: {
    currencyCode: string;
    subtotal: number;
    discountTotal: number;
    shippingTotal: number;
    taxTotal: number;
    total: number;
    items: Array<{
      id: string;
      title: string;
      variantTitle?: string | null;
      sku?: string | null;
      fulfilledQuantity: number;
      quantity: number;
      unitPrice: number;
      subtotal: number;
    }>;
  };
  refundedTotal: number;
  netTotal: number;
}) {
  return (
    <Card className="space-y-4">
      <h2 className="text-sm font-semibold text-slate-900">Summary</h2>
      <div className="divide-y divide-slate-100">
        {order.items.map((item) => (
          <div key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
            <div className="min-w-0">
              <p className="break-words font-medium text-slate-900">{item.title}</p>
              <p className="break-words text-xs text-slate-500">
                {item.variantTitle ?? "Standard"} {item.sku ? `· ${item.sku}` : ""} · Fulfilled{" "}
                {item.fulfilledQuantity}/{item.quantity}
              </p>
            </div>
            <div className="shrink-0 text-right">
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
  );
}

function OrderShippingAddressCard({
  address,
}: {
  address: {
    address1: string;
    address2?: string | null;
    city: string;
    postalCode?: string | null;
    countryCode: string;
  } | null;
}) {
  return (
    <Card className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-900">Shipping Address</h2>
      {address ? (
        <div className="text-xs leading-relaxed text-slate-600">
          <p>{address.address1}</p>
          {address.address2 && <p>{address.address2}</p>}
          <p>
            {address.city}
            {address.postalCode ? `, ${address.postalCode}` : ""}
          </p>
          <p className="uppercase">{address.countryCode}</p>
        </div>
      ) : (
        <p className="text-xs text-slate-400">No shipping address recorded.</p>
      )}
    </Card>
  );
}

function computeOrderTotals(order: {
  total: number;
  paymentCollections?: Array<{ capturedAmount: number; refundedAmount: number }>;
}) {
  const paymentCollections = order.paymentCollections ?? [];
  const capturedTotal = paymentCollections.reduce((sum, col) => sum + col.capturedAmount, 0);
  const refundedTotal = paymentCollections.reduce((sum, col) => sum + col.refundedAmount, 0);

  return {
    capturedTotal,
    refundedTotal,
    remainingRefundable: Math.max(0, capturedTotal - refundedTotal),
    netTotal: Math.max(0, order.total - refundedTotal),
  };
}

function resolveOrderOverlayState(activeOverlay: OrderOverlay | null | undefined) {
  return {
    isInvoiceOpen: activeOverlay?.kind === "invoice",
    isRefundOpen: activeOverlay?.kind === "refund",
    isFulfillOpen: activeOverlay?.kind === "fulfill",
    isReturnOpen: activeOverlay?.kind === "return",
    receivingReturn: activeOverlay?.kind === "receive-return" ? activeOverlay.orderReturn : null,
    shippingTarget: activeOverlay?.kind === "ship" ? activeOverlay.fulfillment : null,
  };
}

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const canWrite = useCanPermission("orders:write");
  const canFulfill = useCanPermission("fulfillment:write");
  const canSettings = useCanPermission("settings:read");
  const confirm = useConfirm();
  const overlay = useDisclosure<OrderOverlay>();

  const activeOverlay = overlay.data;
  const {
    isInvoiceOpen,
    isRefundOpen,
    isFulfillOpen,
    isReturnOpen,
    receivingReturn,
    shippingTarget,
  } = resolveOrderOverlayState(activeOverlay);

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
    return <OrderDetailLoadingSkeleton />;
  }

  if (error) {
    return <QueryErrorCard error={error} onRetry={() => void refetch()} />;
  }

  if (!order) {
    return <NotFoundCard label="Order not found." />;
  }

  const fulfillments = order.fulfillments ?? [];
  const { refundedTotal, remainingRefundable, netTotal } = computeOrderTotals(order);
  const returnableLines = computeReturnableLines(order);
  const canCancelOrder = canWrite && isOrderCancelable(order);
  const defaultWarehouseId = fulfillments.find((f) => f.locationId)?.locationId ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <h1 className="text-2xl font-semibold text-slate-900">
              Order {formatOrderNumber(order.displayId)}
            </h1>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge status={order.status} />
              <StatusBadge status={order.paymentStatus} />
              <StatusBadge status={order.fulfillmentStatus} />
            </div>
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
            <span className="break-all font-mono">{order.id}</span>
            <span className="hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="whitespace-nowrap">Placed {formatDateTime(order.createdAt)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => overlay.open({ kind: "invoice" })}>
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

      <div className="space-y-6">
        <PluginSlot name="order.details.before" context={{ orderId: order.id, order }} />
        <PluginSlot name="order.details.side.before" context={{ orderId: order.id, order }} />

        <OrderSummaryCard order={order} refundedTotal={refundedTotal} netTotal={netTotal} />

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Customer</h2>
          <p className="break-all text-sm text-slate-700">{order.email ?? "Guest Checkout"}</p>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="neutral">Currency: {order.currencyCode.toUpperCase()}</Badge>
            <Badge variant="accent">Region: {order.regionId.slice(0, 12)}...</Badge>
          </div>
        </Card>

        <OrderShippingAddressCard address={order.shippingAddress ?? null} />

        <OrderPaymentCard
          order={order}
          canWrite={canWrite}
          isCapturing={captureMutation.isPending}
          onCapture={() => captureMutation.mutate()}
          onOpenRefund={() => overlay.open({ kind: "refund" })}
        />

        <OrderFulfillmentsCard
          order={order}
          canFulfill={canFulfill}
          canCreateShipment={
            canFulfill && unfulfilledItems.length > 0 && order.status !== "canceled"
          }
          isShipping={shipFulfillmentMutation.isPending}
          isDelivering={deliverFulfillmentMutation.isPending}
          isCanceling={cancelFulfillmentMutation.isPending}
          onCreateShipment={() => overlay.open({ kind: "fulfill" })}
          onOpenShip={(ful) => overlay.open({ kind: "ship", fulfillment: ful })}
          onMarkDelivered={(fulId) => deliverFulfillmentMutation.mutate(fulId)}
          onRequestCancel={(fulId) => {
            void confirm({
              title: "Cancel Shipment",
              description:
                "Cancel this fulfillment shipment and return its items to unfulfilled status?",
              confirmLabel: "Cancel Shipment",
              onConfirm: async () => {
                await cancelFulfillmentMutation.mutateAsync(fulId);
              },
            });
          }}
        />

        <OrderReturnsCard
          order={order}
          canWrite={canWrite}
          canCreateReturn={canWrite && returnableLines.length > 0 && order.status !== "canceled"}
          remainingRefundable={remainingRefundable}
          isReceiving={receiveReturnMutation.isPending}
          isCanceling={cancelReturnMutation.isPending}
          onCreateReturn={() => overlay.open({ kind: "return" })}
          onOpenReceiveReturn={(orderReturn) =>
            overlay.open({ kind: "receive-return", orderReturn })
          }
          onRequestCancelReturn={(returnId) => {
            void confirm({
              title: "Cancel Return Request",
              description:
                "Cancel this pending return request? No stock or payment changes will be made.",
              confirmLabel: "Cancel Return",
              onConfirm: async () => {
                await cancelReturnMutation.mutateAsync(returnId);
              },
            });
          }}
          onOpenRefundReturn={(amount, reason) => overlay.open({ kind: "refund", amount, reason })}
        />

        <OrderTimelineTable
          events={eventsQuery.data?.events ?? []}
          isLoading={eventsQuery.isLoading}
          canWrite={canWrite}
          isAddingNote={addNoteMutation.isPending}
          onAddNote={async (message) => {
            await addNoteMutation.mutateAsync(message);
          }}
        />

        <AuditLogSection
          resourceType="order"
          resourceId={order.id}
          title="Change History"
          emptyMessage="No refund audit records for this order yet."
        />

        <PluginSlot name="order.details.after" context={{ orderId: order.id, order }} />
        <PluginSlot name="order.details.side.after" context={{ orderId: order.id, order }} />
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
