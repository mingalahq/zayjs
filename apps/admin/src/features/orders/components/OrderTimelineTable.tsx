import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconCircleCheck as CheckCircle2,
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

export function OrderEventIcon({ type }: { type: OrderEventType }) {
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

export function OrderTimelineTable({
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

  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">Activity</h2>
        <span className="text-xs text-slate-400">{events.length} events</span>
      </div>

      {canWrite && (
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-2" noValidate>
          <Textarea
            rows={2}
            aria-label="Internal note"
            placeholder="Add an internal note..."
            {...form.register("message")}
          />
          {form.formState.errors.message && (
            <p role="alert" className="text-xs text-rose-600">
              {form.formState.errors.message.message}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="secondary" disabled={isAddingNote}>
              {isAddingNote ? "Saving..." : "Add Note"}
            </Button>
          </div>
        </form>
      )}

      <OrderEventsTable events={events} isLoading={isLoading} />
    </Card>
  );
}

export function OrderEventsTable({
  events,
  isLoading,
}: {
  events: OrderEventDTO[];
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }

  if (events.length === 0) {
    return <p className="py-2 text-xs text-slate-400">No activity recorded yet.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-100 text-slate-500">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Activity
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Actor
            </th>
            <th scope="col" className="whitespace-nowrap px-3 py-2 text-right font-medium">
              Timestamp
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {events.map((event) => (
            <tr key={event.id}>
              <td className="max-w-[260px] px-3 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
                    <OrderEventIcon type={event.type} />
                  </span>
                  <span className="min-w-0 break-words font-medium text-slate-800">
                    {event.message}
                  </span>
                </div>
              </td>
              <td
                title={event.actor ?? undefined}
                className="max-w-[140px] truncate px-3 py-3 text-slate-500"
              >
                {event.actor ?? "—"}
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-right text-slate-500">
                {formatDateTime(event.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
