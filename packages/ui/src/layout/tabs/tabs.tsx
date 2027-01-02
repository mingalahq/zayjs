import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface TabsProps {
  value?: string;
  defaultValue?: string;
  className?: string;
  children: ReactNode;
  onValueChange?: (value: string) => void;
}

export interface TabsTriggerProps extends HTMLAttributes<HTMLButtonElement> {
  disabled?: boolean;
  value: string;
}

export interface TabsContentProps extends HTMLAttributes<HTMLDivElement> {
  value: string;
}

export function Tabs({ value, defaultValue, className, children, onValueChange }: TabsProps) {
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
        className={cn("inline-flex items-center gap-1 rounded-xl bg-surface-muted p-1", className)}
        {...props}
      />
    );
  },
);

export const TabsTrigger = forwardRef<HTMLButtonElement, TabsTriggerProps>(function TabsTrigger(
  { disabled, className, value, ...props },
  ref,
) {
  return (
    <BaseTabs.Tab
      ref={ref}
      value={value}
      disabled={disabled}
      className={cn(
        "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-fg-muted transition outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-ring data-[active]:bg-surface data-[active]:text-fg data-[active]:shadow-xs data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        className,
      )}
      {...props}
    />
  );
});

export const TabsContent = forwardRef<HTMLDivElement, TabsContentProps>(function TabsContent(
  { className, value, ...props },
  ref,
) {
  return (
    <BaseTabs.Panel
      ref={ref}
      value={value}
      className={cn(
        "mt-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    />
  );
});
