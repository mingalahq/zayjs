import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconCircleCheck as CheckCircle2,
  IconClock as Clock,
  IconMessagePlus as MessageSquarePlus,
  IconPackage as Package,
  IconRotate as RotateCcw,
  IconTruck as Truck,
  IconCircleX as XCircle,
} from "@tabler/icons-react";
import type { OrderEventDTO, OrderEventType } from "@zay/types";
import { Button, Card, Skeleton, Textarea } from "@zay/ui";
import { useForm } from "react-hook-form";
import { formatDateTime } from "@/shared/lib/format";
import { type OrderNoteFormValues, orderNoteFormSchema } from "../schemas/order.schema";

function eventIcon(type: OrderEventType) {
  switch (type) {
    case "payment.captured":
    case "fulfillment.delivered":
      return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />;
    case "fulfillment.created":
    case "fulfillment.shipped":
      return <Truck className="h-3.5 w-3.5 text-indigo-600" />;
    case "payment.refunded":
    case "order.return_requested":
      return <RotateCcw className="h-3.5 w-3.5 text-amber-600" />;
    case "order.canceled":
    case "fulfillment.canceled":
      return <XCircle className="h-3.5 w-3.5 text-rose-600" />;
    case "order.note":
      return <MessageSquarePlus className="h-3.5 w-3.5 text-slate-600" />;
    default:
      return <Package className="h-3.5 w-3.5 text-slate-600" />;
  }
}

export function OrderTimelineCard({
  events,
  isLoading,
  canWrite,
  isAddingNote,
  onAddNote,
}: {
  events: OrderEventDTO[];
  isLoading: boolean;
  canWrite: boolean;
  isAddingNote: boolean;
  onAddNote: (message: string) => Promise<void>;
}) {
  const form = useForm<OrderNoteFormValues>({
    resolver: zodResolver(orderNoteFormSchema),
    defaultValues: { message: "" },
  });

  async function handleSubmit(values: OrderNoteFormValues) {
    await onAddNote(values.message);
    form.reset({ message: "" });
  }

  const renderEvents = () => {
    if (isLoading) {
      return (
        <div className="space-y-3 pt-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      );
    }

    if (events.length === 0) {
      return (
        <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
          <Clock className="h-3.5 w-3.5" />
          No activity recorded yet.
        </div>
      );
    }

    return (
      <ol className="space-y-3 border-t border-slate-100 pt-3">
        {events.map((evt) => (
          <li key={evt.id} className="flex items-start gap-2.5 text-xs">
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
              {eventIcon(evt.type)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-800">{evt.message}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {evt.actor ? `${evt.actor} · ` : ""}
                {formatDateTime(evt.createdAt)}
              </p>
            </div>
          </li>
        ))}
      </ol>
    );
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">Activity</h2>
        <span className="text-xs text-slate-400">{events.length} events</span>
      </div>

      {canWrite && (
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-2" noValidate>
          <Textarea rows={2} placeholder="Add an internal note..." {...form.register("message")} />
          {form.formState.errors.message && (
            <p className="text-xs text-rose-600">{form.formState.errors.message.message}</p>
          )}
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="secondary" disabled={isAddingNote}>
              {isAddingNote ? "Saving..." : "Add Note"}
            </Button>
          </div>
        </form>
      )}

      {renderEvents()}
    </Card>
  );
}
