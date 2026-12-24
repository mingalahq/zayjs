import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "#utils";
import { Card } from "../card/card.js";

export type StatTrend = "up" | "down" | "neutral";

export interface StatCardProps extends HTMLAttributes<HTMLDivElement> {
  label: string;
  value: string | number;
  change?: string;
  trend?: StatTrend;
  icon?: ReactNode;
}

const TREND_CLASSES: Record<StatTrend, string> = {
  up: "text-[var(--zay-success,#059669)]",
  down: "text-[var(--zay-danger,#e11d48)]",
  neutral: "text-[var(--zay-fg-muted,#64748b)]",
};

export function StatCard({
  label,
  value,
  change,
  trend = "neutral",
  icon,
  className,
  ...props
}: StatCardProps) {
  return (
    <Card className={cn("p-4 sm:p-5", className)} {...props}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium text-[var(--zay-fg-muted,#64748b)]">{label}</p>
          <p className="text-2xl font-semibold tracking-tight text-[var(--zay-fg,#0f172a)] tabular-nums">
            {value}
          </p>
          {change && <p className={cn("text-xs font-medium", TREND_CLASSES[trend])}>{change}</p>}
        </div>
        {icon && (
          <div className="rounded-xl bg-[var(--zay-bg-muted,#f1f5f9)] p-2 text-[var(--zay-fg-muted,#475569)]">
            {icon}
          </div>
        )}
      </div>
    </Card>
  );
}
