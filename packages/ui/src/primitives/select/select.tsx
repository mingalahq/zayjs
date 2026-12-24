import { Select as BaseSelect } from "@base-ui/react/select";
import { IconCheck as Check, IconChevronDown as ChevronDown } from "@tabler/icons-react";
import { Children, forwardRef, isValidElement, type ReactNode } from "react";
import { cn } from "#utils";
import type { ControlSize } from "../input/input.js";

function collectChildLabels(nodes: ReactNode, map: Map<string, ReactNode>): void {
  Children.forEach(nodes, (node) => {
    if (!isValidElement(node)) {
      return;
    }

    const props = node.props as { value?: unknown; children?: ReactNode };

    if (typeof props.value === "string" && props.children !== undefined) {
      map.set(props.value, props.children);
      return;
    }

    if (props.children !== undefined) {
      collectChildLabels(props.children, map);
    }
  });
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options?: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  name?: string;
  id?: string;
  ariaLabel?: string;
  "aria-label"?: string;
  className?: string;
  size?: ControlSize;
  children?: ReactNode;
}

const SIZE_CLASSES: Record<ControlSize, string> = {
  sm: "px-2.5 py-1.5 text-xs",
  md: "px-3.5 py-2 text-sm",
  lg: "px-4 py-2.5 text-base",
};

export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select(
  {
    value,
    defaultValue,
    onValueChange,
    options = [],
    placeholder = "Select...",
    disabled,
    required,
    invalid,
    name,
    id,
    ariaLabel,
    "aria-label": nativeAriaLabel,
    className,
    size = "md",
    children,
  },
  ref,
) {
  const selectedOption =
    value !== undefined ? options.find((opt) => opt.value === value) : undefined;
  const childLabels = new Map<string, ReactNode>();

  if (children) {
    collectChildLabels(children, childLabels);
  }

  return (
    <BaseSelect.Root
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => {
        if (next !== null && next !== undefined) {
          onValueChange?.(String(next));
        }
      }}
      disabled={disabled}
      required={required}
      name={name}
    >
      <BaseSelect.Trigger
        ref={ref}
        id={id}
        aria-label={nativeAriaLabel ?? ariaLabel}
        aria-invalid={invalid || undefined}
        data-invalid={invalid ? "" : undefined}
        className={cn(
          "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-[var(--zay-bg-subtle,#f8fafc)] text-left text-[var(--zay-fg,#0f172a)] ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)]/70 focus:bg-[var(--zay-bg,#ffffff)] focus:outline-none focus:ring-2 focus:ring-[var(--zay-ring,#0f172a)] data-[invalid]:ring-[var(--zay-danger,#f43f5e)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
          SIZE_CLASSES[size],
          className,
        )}
      >
        <BaseSelect.Value className="truncate">
          {(currentValue) => {
            if (selectedOption) {
              return selectedOption.label;
            }

            if (currentValue !== null && currentValue !== undefined) {
              const key = String(currentValue);
              const matched = options.find((o) => o.value === key);

              if (matched) {
                return matched.label;
              }

              const childLabel = childLabels.get(key);

              if (childLabel !== undefined) {
                return childLabel;
              }

              return key || placeholder;
            }

            return placeholder;
          }}
        </BaseSelect.Value>
        <BaseSelect.Icon className="shrink-0 text-[var(--zay-fg-subtle,#94a3b8)]">
          <ChevronDown className="h-3.5 w-3.5" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>

      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={6} className="z-50 outline-none">
          <BaseSelect.Popup className="max-h-64 min-w-[var(--anchor-width)] overflow-y-auto rounded-xl bg-[var(--zay-bg,#ffffff)] p-1.5 shadow-xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none">
            <BaseSelect.List>
              {children ??
                options.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </SelectItem>
                ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
});

export interface SelectItemProps {
  value: string;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}

export function SelectItem({ value, disabled, className, children }: SelectItemProps) {
  return (
    <BaseSelect.Item
      value={value}
      disabled={disabled}
      className={cn(
        "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--zay-fg,#334155)] outline-none transition data-[highlighted]:bg-[var(--zay-bg-muted,#f1f5f9)] data-[highlighted]:text-[var(--zay-fg,#0f172a)] data-[selected]:font-semibold data-[selected]:text-[var(--zay-fg,#0f172a)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        className,
      )}
    >
      <BaseSelect.ItemText>{children}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className="text-[var(--zay-accent,#4f46e5)]">
        <Check className="h-3.5 w-3.5" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}

export function SelectGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <BaseSelect.Group>
      <BaseSelect.GroupLabel className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[var(--zay-fg-subtle,#94a3b8)] uppercase">
        {label}
      </BaseSelect.GroupLabel>
      {children}
    </BaseSelect.Group>
  );
}

export { BaseSelect };
