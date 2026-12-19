import {
  IconCircleCheck as CheckCircle2,
  IconPackageImport as PackageCheck,
  IconSend as Send,
  IconTruck as Truck,
} from "@tabler/icons-react";
import type { FulfillmentDTO, OrderDTO } from "@zay/types";
import { Button, Card, StatusBadge } from "@zay/ui";
import { formatDateTime } from "@/shared/lib/format";

export interface OrderFulfillmentsCardProps {
  order: OrderDTO;
  canFulfill: boolean;
  canCreateShipment: boolean;
  isShipping: boolean;
  isDelivering: boolean;
  isCanceling: boolean;
  onCreateShipment: () => void;
  onOpenShip: (fulfillment: FulfillmentDTO) => void;
  onMarkDelivered: (fulfillmentId: string) => void;
  onRequestCancel: (fulfillmentId: string) => void;
}

export function OrderFulfillmentsCard({
  order,
  canFulfill,
  canCreateShipment,
  isShipping,
  isDelivering,
  isCanceling,
  onCreateShipment,
  onOpenShip,
  onMarkDelivered,
  onRequestCancel,
}: OrderFulfillmentsCardProps) {
  const fulfillments = order.fulfillments ?? [];

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Fulfillments</h2>
          <StatusBadge status={order.fulfillmentStatus} />
        </div>
        {canCreateShipment && (
          <Button
            size="sm"
            variant={order.paymentStatus === "captured" ? "primary" : "secondary"}
            onClick={onCreateShipment}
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
              <div key={ful.id} className="space-y-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PackageCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0">
                      <p className="break-all font-mono font-semibold text-slate-900">
                        {ful.trackingNumber ?? ful.id}
                      </p>
                      <p className="break-words text-slate-500">
                        Provider: {ful.providerId} · {ful.items.length} item line(s)
                        {ful.shippedAt ? ` · Shipped ${formatDateTime(ful.shippedAt)}` : ""}
                        {ful.deliveredAt ? ` · Delivered ${formatDateTime(ful.deliveredAt)}` : ""}
                      </p>
                    </div>
                  </div>
                </div>

                {canFulfill && !isCanceled && !isDelivered && (
                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-200/60 pt-2.5">
                    {!isShipped ? (
                      <Button size="sm" disabled={isShipping} onClick={() => onOpenShip(ful)}>
                        <Send className="h-3.5 w-3.5" />
                        Mark Shipped
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={isDelivering}
                        onClick={() => onMarkDelivered(ful.id)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark Delivered
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={isCanceling}
                      onClick={() => onRequestCancel(ful.id)}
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
  );
}
