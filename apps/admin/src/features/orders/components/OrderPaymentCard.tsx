import { IconCircleCheck as CheckCircle2, IconRotate as RotateCcw } from "@tabler/icons-react";
import type { OrderDTO } from "@zay/types";
import { Button, Card, StatusBadge } from "@zay/ui";
import { formatMinorAmount } from "@/shared/lib/format";

export interface OrderPaymentCardProps {
  order: OrderDTO;
  canWrite: boolean;
  isCapturing: boolean;
  onCapture: () => void;
  onOpenRefund: () => void;
}

export function OrderPaymentCard({
  order,
  canWrite,
  isCapturing,
  onCapture,
  onOpenRefund,
}: OrderPaymentCardProps) {
  const paymentCollections = order.paymentCollections ?? [];

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Payments</h2>
          <StatusBadge status={order.paymentStatus} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && order.paymentStatus === "authorized" && (
            <Button size="sm" disabled={isCapturing} onClick={onCapture}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Capture Payment
            </Button>
          )}
          {canWrite &&
            (order.paymentStatus === "captured" ||
              order.paymentStatus === "partially_refunded") && (
              <Button size="sm" variant="secondary" onClick={onOpenRefund}>
                <RotateCcw className="h-3.5 w-3.5" />
                Refund
              </Button>
            )}
        </div>
      </div>

      {paymentCollections.map((col) => (
        <div key={col.id} className="space-y-2 rounded-xl bg-slate-50 p-4 text-xs">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span className="min-w-0 break-all font-mono text-slate-600">{col.id}</span>
            <span className="shrink-0 font-semibold tabular-nums text-slate-900">
              Captured: {formatMinorAmount(col.capturedAmount, col.currencyCode)} /{" "}
              {formatMinorAmount(col.amount, col.currencyCode)}
            </span>
          </div>
          {col.payments.map((p) => (
            <div key={p.id} className="space-y-1 border-t border-slate-200/70 pt-2">
              <div className="flex flex-col gap-1 text-slate-600 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <span className="min-w-0 break-all">
                  Provider: <strong>{p.providerId}</strong> ({p.externalTransactionId})
                </span>
                <span className="shrink-0 tabular-nums">
                  Refunded: {formatMinorAmount(p.refundedAmount, p.currencyCode)}
                </span>
              </div>
              {p.refunds.map((r) => (
                <div key={r.id} className="flex items-start justify-between gap-2 text-rose-700">
                  <span className="min-w-0 break-words">Refund ({r.reason ?? "No reason"})</span>
                  <span className="shrink-0 tabular-nums">
                    -{formatMinorAmount(r.amount, p.currencyCode)}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </Card>
  );
}
