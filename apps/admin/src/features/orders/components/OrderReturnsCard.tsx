import { IconCircleCheck as CheckCircle2, IconRotate as RotateCcw } from "@tabler/icons-react";
import type { OrderDTO, OrderReturnDTO } from "@zay/types";
import { Badge, Button, Card, StatusBadge } from "@zay/ui";
import { formatMinorAmount } from "@/shared/lib/format";

export interface OrderReturnsCardProps {
  order: OrderDTO;
  canWrite: boolean;
  canCreateReturn: boolean;
  remainingRefundable: number;
  isReceiving: boolean;
  isCanceling: boolean;
  onCreateReturn: () => void;
  onOpenReceiveReturn: (orderReturn: OrderReturnDTO) => void;
  onRequestCancelReturn: (returnId: string) => void;
  onOpenRefundReturn: (amount: number, reason: string) => void;
}

export function OrderReturnsCard({
  order,
  canWrite,
  canCreateReturn,
  remainingRefundable,
  isReceiving,
  isCanceling,
  onCreateReturn,
  onOpenReceiveReturn,
  onRequestCancelReturn,
  onOpenRefundReturn,
}: OrderReturnsCardProps) {
  const returns = order.returns ?? [];

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Returns</h2>
          <Badge variant="neutral">{returns.length}</Badge>
        </div>
        {canCreateReturn && (
          <Button size="sm" variant="secondary" onClick={onCreateReturn}>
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
              <div key={ret.id} className="space-y-2.5 rounded-xl bg-slate-50 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-all font-mono font-semibold text-slate-900">{ret.id}</p>
                    <p className="break-words text-slate-500">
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
                      disabled={isReceiving}
                      onClick={() => onOpenReceiveReturn(ret)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Receive & Restock
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={isCanceling}
                      onClick={() => onRequestCancelReturn(ret.id)}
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
                        onOpenRefundReturn(suggestedRefund, ret.reason || `Return ${ret.id}`)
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
  );
}
