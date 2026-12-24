import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface TabsProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children: ReactNode;
}

export function Tabs({ value, defaultValue, onValueChange, className, children }: TabsProps) {
  return (
    <BaseTabs.Root
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => {
        if (next !== null && next !== undefined) {
          onValueChange?.(String(next));
        }
      }}
      className={cn("w-full", className)}
    >
      {children}
    </BaseTabs.Root>
  );
}

export const TabsList = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function TabsList({ className, ...props }, ref) {
    return (
      <BaseTabs.List
        ref={ref}
        className={cn(
          "inline-flex items-center gap-1 rounded-xl bg-[var(--zay-bg-muted,#f1f5f9)] p-1",
          className,
        )}
        {...props}
      />
    );
  },
);

export interface TabsTriggerProps extends HTMLAttributes<HTMLButtonElement> {
  value: string;
  disabled?: boolean;
}

export const TabsTrigger = forwardRef<HTMLButtonElement, TabsTriggerProps>(function TabsTrigger(
  { className, value, disabled, ...props },
  ref,
) {
  return (
    <BaseTabs.Tab
      ref={ref}
      value={value}
      disabled={disabled}
      className={cn(
        "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--zay-fg-muted,#475569)] transition outline-none hover:text-[var(--zay-fg,#0f172a)] focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)] data-[active]:bg-[var(--zay-bg,#ffffff)] data-[active]:text-[var(--zay-fg,#0f172a)] data-[active]:shadow-xs data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        className,
      )}
      {...props}
    />
  );
});

export interface TabsContentProps extends HTMLAttributes<HTMLDivElement> {
  value: string;
}

export const TabsContent = forwardRef<HTMLDivElement, TabsContentProps>(function TabsContent(
  { className, value, ...props },
  ref,
) {
  return (
    <BaseTabs.Panel
      ref={ref}
      value={value}
      className={cn(
        "mt-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)]",
        className,
      )}
      {...props}
    />
  );
});
