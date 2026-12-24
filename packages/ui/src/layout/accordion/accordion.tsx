import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { IconChevronDown as ChevronDown } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { cn } from "#utils";

export interface AccordionProps {
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
  multiple?: boolean;
  className?: string;
  children: ReactNode;
}

export function Accordion({
  value,
  defaultValue,
  onValueChange,
  multiple = false,
  className,
  children,
}: AccordionProps) {
  return (
    <BaseAccordion.Root
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => onValueChange?.(next.map(String))}
      multiple={multiple}
      className={cn(
        "divide-y divide-[var(--zay-border,#e2e8f0)] rounded-2xl border border-[var(--zay-border,#e2e8f0)]",
        className,
      )}
    >
      {children}
    </BaseAccordion.Root>
  );
}

export function AccordionItem({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <BaseAccordion.Item value={value} className={cn("px-4", className)}>
      {children}
    </BaseAccordion.Item>
  );
}

export function AccordionTrigger({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <BaseAccordion.Header>
      <BaseAccordion.Trigger
        className={cn(
          "group flex w-full cursor-pointer items-center justify-between gap-2 py-3.5 text-left text-sm font-medium text-[var(--zay-fg,#0f172a)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)]",
          className,
        )}
      >
        <span>{children}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--zay-fg-subtle,#94a3b8)] transition-transform duration-200 group-data-[panel-open]:rotate-180" />
      </BaseAccordion.Trigger>
    </BaseAccordion.Header>
  );
}

export function AccordionContent({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <BaseAccordion.Panel
      className={cn("pb-4 text-sm text-[var(--zay-fg-muted,#475569)]", className)}
    >
      {children}
    </BaseAccordion.Panel>
  );
}
