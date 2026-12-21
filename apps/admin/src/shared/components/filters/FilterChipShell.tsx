import { IconX as X } from "@tabler/icons-react";
import { Popover, PopoverContent, PopoverTrigger } from "@zay/ui";
import type { ReactNode } from "react";

export interface FilterChipShellProps {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemove: () => void;
  triggerContent: ReactNode;
  children: ReactNode;
}

export function FilterChipShell({
  label,
  open,
  onOpenChange,
  onRemove,
  triggerContent,
  children,
}: FilterChipShellProps) {
  return (
    <div className="inline-flex h-7 items-stretch overflow-hidden rounded-lg border border-slate-200/90 bg-white text-xs shadow-2xs">
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="inline-flex cursor-pointer items-center transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
            />
          }
        >
          {triggerContent}
        </PopoverTrigger>
        <PopoverContent side="bottom" align="start" sideOffset={6} className="w-64 p-0">
          {children}
        </PopoverContent>
      </Popover>

      <button
        type="button"
        aria-label={`Remove ${label} filter`}
        onClick={onRemove}
        className="inline-flex cursor-pointer items-center border-l border-slate-200/80 px-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}
