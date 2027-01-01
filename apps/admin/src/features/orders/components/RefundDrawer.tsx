import { zodResolver } from "@hookform/resolvers/zod";
import type { OrderDTO, RefundReasonDTO } from "@zay/types";
import { Button, Drawer, Field, Input } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { formatMinorAmount } from "@/shared/lib/format";
import { type RefundOrderFormValues, refundOrderFormSchema } from "../schemas/order-schema";

export function RefundDrawer({
  open,
  onClose,
  order,
  isPending,
  initialAmount,
  initialReason,
  maxRefundable,
  refundReasons = [],
  onSubmitRefund,
}: {
  open: boolean;
  onClose: () => void;
  order: OrderDTO;
  isPending: boolean;
  initialAmount?: number;
  initialReason?: string;
  maxRefundable?: number;
  refundReasons?: RefundReasonDTO[];
  onSubmitRefund: (values: { amount: number; reason: string }) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<RefundOrderFormValues>({
    resolver: zodResolver(refundOrderFormSchema),
    defaultValues: { amount: initialAmount ?? 0, reason: initialReason ?? "" },
  });

  useEffect(() => {
    if (open) {
      reset({
        amount: initialAmount ?? 0,
        reason: initialReason ?? "",
      });
    }
  }, [open, initialAmount, initialReason, reset]);

  const handleRefund = async (values: RefundOrderFormValues) => {
    await onSubmitRefund({
      amount: values.amount,
      reason: values.reason?.trim() || "Admin refund",
    });
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Issue Refund"
      description={`Order ${formatOrderNumber(order.displayId)} · Amount in ${order.currencyCode.toUpperCase()}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="refund-order-form" disabled={isPending}>
            {isPending ? "Refunding..." : "Refund"}
          </Button>
        </>
      }
    >
      <form
        id="refund-order-form"
        onSubmit={handleSubmit(handleRefund)}
        className="space-y-4"
        noValidate
      >
        <Field
          label={`Amount (${order.currencyCode.toUpperCase()} minor units)`}
          required
          hint={
            maxRefundable !== undefined
              ? `Remaining refundable balance: ${formatMinorAmount(maxRefundable, order.currencyCode)}`
              : undefined
          }
          error={errors.amount?.message}
        >
          <Input
            type="number"
            min={1}
            max={maxRefundable}
            {...register("amount")}
            placeholder="e.g. 500"
          />
        </Field>
        <Field label="Reason" error={errors.reason?.message}>
          <Input {...register("reason")} placeholder="e.g. Partial item return" />
        </Field>
        {refundReasons.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-500">Quick reasons</p>
            <div className="flex flex-wrap gap-1.5">
              {refundReasons.map((reason) => (
                <button
                  key={reason.id}
                  type="button"
                  onClick={() => setValue("reason", reason.label, { shouldDirty: true })}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-200"
                >
                  {reason.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </form>
    </Drawer>
  );
}
