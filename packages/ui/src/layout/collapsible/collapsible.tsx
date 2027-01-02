import { Collapsible as BaseCollapsible } from "@base-ui/react/collapsible";
import type { ReactNode } from "react";
import { cn } from "#utils";

export interface CollapsibleProps {
  open?: boolean;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}

export function Collapsible({
  open,
  defaultOpen,
  className,
  children,
  onOpenChange,
}: CollapsibleProps) {
  return (
    <BaseCollapsible.Root
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
      className={cn("w-full", className)}
    >
      {children}
    </BaseCollapsible.Root>
  );
}

export const CollapsibleTrigger = BaseCollapsible.Trigger;

export function CollapsibleContent({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <BaseCollapsible.Panel className={cn("mt-2", className)}>{children}</BaseCollapsible.Panel>
  );
}
