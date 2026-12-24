import { cn } from "#utils";

export interface OrderTimelineEvent {
  id: string;
  title: string;
  description?: string;
  timestamp: string;
  tone?: "neutral" | "success" | "warning" | "danger";
}

export interface OrderTimelineProps {
  events: OrderTimelineEvent[];
  emptyMessage?: string;
  className?: string;
}

const TONE_DOT: Record<NonNullable<OrderTimelineEvent["tone"]>, string> = {
  neutral: "bg-slate-400",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
};

export function OrderTimeline({
  events,
  emptyMessage = "No order activity yet.",
  className,
}: OrderTimelineProps) {
  if (events.length === 0) {
    return (
      <p className={cn("text-xs text-[var(--zay-fg-muted,#475569)]", className)}>{emptyMessage}</p>
    );
  }

  return (
    <ol
      className={cn(
        "relative space-y-4 border-l border-[var(--zay-border,#e2e8f0)] pl-5",
        className,
      )}
    >
      {events.map((ev) => (
        <li key={ev.id} className="relative">
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full ring-4 ring-[var(--zay-bg,#ffffff)]",
              TONE_DOT[ev.tone ?? "neutral"],
            )}
          />
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-[var(--zay-fg,#0f172a)]">{ev.title}</p>
            <time className="text-xs text-[var(--zay-fg-subtle,#94a3b8)]">{ev.timestamp}</time>
          </div>
          {ev.description && (
            <p className="mt-0.5 text-xs text-[var(--zay-fg-muted,#64748b)]">{ev.description}</p>
          )}
        </li>
      ))}
    </ol>
  );
}
