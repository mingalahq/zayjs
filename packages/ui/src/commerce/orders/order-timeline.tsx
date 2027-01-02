import { cn } from "#utils";

export interface OrderTimelineEvent {
  id: string;
  title: string;
  description?: string;
  timestamp: string;
  tone?: "neutral" | "success" | "warning" | "danger";
}

export interface OrderTimelineProps {
  emptyMessage?: string;
  className?: string;
  events: OrderTimelineEvent[];
}

const TONE_DOT: Record<NonNullable<OrderTimelineEvent["tone"]>, string> = {
  neutral: "bg-slate-400",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
};

export function OrderTimeline({
  emptyMessage = "No order activity yet.",
  className,
  events,
}: OrderTimelineProps) {
  if (events.length === 0) {
    return <p className={cn("text-xs text-fg-muted", className)}>{emptyMessage}</p>;
  }

  return (
    <ol className={cn("relative space-y-4 border-l border-border pl-5", className)}>
      {events.map((ev) => (
        <li key={ev.id} className="relative">
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full ring-4 ring-surface",
              TONE_DOT[ev.tone ?? "neutral"],
            )}
          />
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-fg">{ev.title}</p>
            <time className="text-xs text-fg-subtle">{ev.timestamp}</time>
          </div>
          {ev.description && <p className="mt-0.5 text-xs text-fg-muted">{ev.description}</p>}
        </li>
      ))}
    </ol>
  );
}
