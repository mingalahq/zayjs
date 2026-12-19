import { zodResolver } from "@hookform/resolvers/zod";
import type { OrderDTO, ReturnReasonDTO } from "@zay/types";
import { Button, Drawer, Field, Input } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import {
  type CreateReturnFormValues,
  createReturnFormSchema,
} from "@/features/orders/schemas/order.schema";
import { formatMinorAmount } from "@/shared/lib/format";

export interface ReturnableOrderLine {
  orderItemId: string;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  unitPrice: number;
  fulfilledQuantity: number;
  alreadyReturned: number;
  returnableQuantity: number;
}

export function computeReturnableLines(order: OrderDTO): ReturnableOrderLine[] {
  const returnedByItem = new Map<string, number>();

  for (const ret of order.returns ?? []) {
    if (ret.status === "canceled") {
      continue;
    }

    for (const item of ret.items) {
      returnedByItem.set(
        item.orderItemId,
        (returnedByItem.get(item.orderItemId) ?? 0) + item.quantity,
      );
    }
  }

  return order.items
    .map((line) => {
      const alreadyReturned = returnedByItem.get(line.id) ?? 0;
      const returnableQuantity = Math.max(0, line.fulfilledQuantity - alreadyReturned);

      return {
        orderItemId: line.id,
        title: line.title,
        variantTitle: line.variantTitle ?? null,
        sku: line.sku ?? null,
        unitPrice: line.unitPrice,
        fulfilledQuantity: line.fulfilledQuantity,
        alreadyReturned,
        returnableQuantity,
      };
    })
    .filter((line) => line.returnableQuantity > 0);
}

export function ReturnDrawer({
  open,
  onClose,
  order,
  returnableLines,
  returnReasons = [],
  isPending,
  onSubmitReturn,
}: {
  open: boolean;
  onClose: () => void;
  order: OrderDTO;
  returnableLines: ReturnableOrderLine[];
  returnReasons?: ReturnReasonDTO[];
  isPending: boolean;
  onSubmitReturn: (payload: {
    items: Array<{ orderItemId: string; quantity: number }>;
    reason?: string;
  }) => Promise<void>;
}) {
  const {
    register,
    watch,
    setValue,
    reset,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateReturnFormValues>({
    resolver: zodResolver(createReturnFormSchema),
    defaultValues: {
      quantities: {},
      reason: "",
    },
  });

  const quantities = watch("quantities");

  useEffect(() => {
    if (!open) {
      return;
    }

    const defaults: Record<string, number> = {};

    for (const line of returnableLines) {
      defaults[line.orderItemId] = line.returnableQuantity;
    }

    reset({
      quantities: defaults,
      reason: "",
    });
  }, [open, returnableLines, reset]);

  const selectedItems = useMemo(
    () =>
      returnableLines
        .map((line) => ({
          orderItemId: line.orderItemId,
          quantity: Math.min(
            line.returnableQuantity,
            Math.max(0, quantities[line.orderItemId] ?? 0),
          ),
          unitPrice: line.unitPrice,
        }))
        .filter((item) => item.quantity > 0),
    [quantities, returnableLines],
  );

  const estimatedRefund = selectedItems.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0,
  );

  async function onSubmit(values: CreateReturnFormValues) {
    const items = returnableLines
      .map((line) => ({
        orderItemId: line.orderItemId,
        quantity: Math.min(
          line.returnableQuantity,
          Math.max(0, values.quantities[line.orderItemId] ?? 0),
        ),
      }))
      .filter((item) => item.quantity > 0);

    await onSubmitReturn({
      items,
      reason: values.reason || undefined,
    });
    onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Create Return"
      description={`Order ${formatOrderNumber(order.displayId)} · Select fulfilled items being returned`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="create-return-form"
            disabled={isPending || selectedItems.length === 0}
          >
            {isPending ? "Creating..." : "Create Return"}
          </Button>
        </>
      }
    >
      <form
        id="create-return-form"
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-4"
        noValidate
      >
        <div className="space-y-2.5">
          {returnableLines.map((line) => (
            <div
              key={line.orderItemId}
              className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-3 text-xs"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-900">{line.title}</p>
                <p className="text-slate-500">
                  {line.variantTitle ?? "Standard"}
                  {line.sku ? ` · ${line.sku}` : ""} · Returnable: {line.returnableQuantity} of{" "}
                  {line.fulfilledQuantity}
                </p>
              </div>
              <Input
                type="number"
                aria-label={`Quantity to return for ${line.title}`}
                min={0}
                max={line.returnableQuantity}
                value={quantities[line.orderItemId] ?? 0}
                onChange={(e) => {
                  const next = Number.parseInt(e.target.value, 10);
                  const nextQty = Number.isFinite(next)
                    ? Math.min(line.returnableQuantity, Math.max(0, next))
                    : 0;
                  setValue(
                    "quantities",
                    {
                      ...quantities,
                      [line.orderItemId]: nextQty,
                    },
                    { shouldValidate: true },
                  );
                }}
                className="w-20 shrink-0 text-center"
              />
            </div>
          ))}
        </div>

        <Field
          label="Return Reason"
          hint="Optional — helps track damaged vs. sellable returns"
          error={errors.reason?.message}
        >
          <Input {...register("reason")} placeholder="e.g. Wrong size, Damaged in transit" />
        </Field>

        {returnReasons.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-500">Configured reasons</p>
            <div className="flex flex-wrap gap-1.5">
              {returnReasons.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setValue("reason", r.label, { shouldValidate: true })}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-200"
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
          <span className="text-slate-600">Estimated item value</span>
          <span className="font-semibold text-slate-900">
            {formatMinorAmount(estimatedRefund, order.currencyCode)}
          </span>
        </div>

        {typeof errors.quantities?.message === "string" && (
          <p role="alert" className="text-xs font-medium text-rose-600">
            {errors.quantities.message}
          </p>
        )}
      </form>
    </Drawer>
  );
}
