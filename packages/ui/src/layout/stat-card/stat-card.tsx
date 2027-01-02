import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "#utils";
import { Card } from "../card/card.js";

export type StatTrend = "up" | "down" | "neutral";

export interface StatCardProps extends HTMLAttributes<HTMLDivElement> {
  label: string;
  change?: string;
  trend?: StatTrend;
  value: string | number;
  icon?: ReactNode;
}

const TREND_CLASSES: Record<StatTrend, string> = {
  up: "text-success",
  down: "text-danger",
  neutral: "text-fg-muted",
};

export function StatCard({
  label,
  change,
  trend = "neutral",
  className,
  value,
  icon,
  ...props
}: StatCardProps) {
  return (
    <Card className={cn("p-4 sm:p-5", className)} {...props}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium text-fg-muted">{label}</p>
          <p className="text-2xl font-semibold tracking-tight text-fg tabular-nums">{value}</p>
          {change && <p className={cn("text-xs font-medium", TREND_CLASSES[trend])}>{change}</p>}
        </div>
        {icon && (
          <div className="shrink-0 rounded-xl bg-surface-muted p-2 text-fg-muted">{icon}</div>
        )}
      </div>
    </Card>
  );
}
