import { Progress as BaseProgress } from "@base-ui/react/progress";
import { cn } from "#utils";

export interface ProgressProps {
  value: number | null;
  max?: number;
  label?: string;
  showValue?: boolean;
  className?: string;
}

export function Progress({ value, max = 100, label, showValue = false, className }: ProgressProps) {
  return (
    <BaseProgress.Root value={value} max={max} className={cn("w-full space-y-1.5", className)}>
      {(label || showValue) && (
        <div className="flex items-center justify-between text-xs font-medium text-fg-muted">
          {label ? <BaseProgress.Label>{label}</BaseProgress.Label> : <span />}
          {showValue && <BaseProgress.Value className="tabular-nums" />}
        </div>
      )}
      <BaseProgress.Track className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
        <BaseProgress.Indicator className="h-full rounded-full bg-primary transition-all" />
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
}
