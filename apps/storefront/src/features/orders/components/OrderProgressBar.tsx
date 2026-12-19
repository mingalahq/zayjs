import { IconCheck as Check } from "@tabler/icons-react";
import type { OrderDTO } from "@zay/types";
import { TruncatedText } from "@/shared/components/TruncatedText";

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

function getProgressStepLabelClass(isCurrent: boolean, completed: boolean): string {
  if (isCurrent) {
    return "truncate text-[11px] font-semibold text-neutral-950 sm:text-xs";
  }

  if (completed) {
    return "truncate text-[11px] font-medium text-neutral-700 sm:text-xs";
  }

  return "truncate text-[11px] font-medium text-neutral-400 sm:text-xs";
}

export function OrderProgressBar({ order }: { order: OrderDTO }) {
  const activeStep = getProgressStepIndex(order);

  return (
    <div className="border-t border-neutral-100 pt-5">
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4" aria-label="Order progress">
        {PROGRESS_STEPS.map((step, idx) => {
          const completed = idx <= activeStep;
          const isCurrent = idx === activeStep;

          return (
            <li
              key={step.key}
              aria-current={isCurrent ? "step" : undefined}
              className="min-w-0 space-y-2"
            >
              <div
                className={
                  completed
                    ? "h-1.5 w-full rounded-full bg-neutral-950 transition-colors"
                    : "h-1.5 w-full rounded-full bg-neutral-200 transition-colors"
                }
              />
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={
                    completed
                      ? "hidden h-4 w-4 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-white sm:inline-flex"
                      : "hidden h-4 w-4 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[10px] font-semibold text-neutral-400 sm:inline-flex"
                  }
                >
                  {completed ? <Check className="h-2.5 w-2.5" /> : idx + 1}
                </span>
                <TruncatedText className={getProgressStepLabelClass(isCurrent, completed)}>
                  {step.label}
                </TruncatedText>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
