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
          "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-slate-50 text-left text-slate-900 ring-1 ring-slate-900/10 transition hover:bg-slate-100/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 data-[invalid]:ring-rose-500 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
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

              return key;
            }

            return placeholder;
          }}
        </BaseSelect.Value>
        <BaseSelect.Icon className="shrink-0 text-slate-400">
          <ChevronDown className="h-3.5 w-3.5" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>

      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={6} className="z-50 outline-none">
          <BaseSelect.Popup className="max-h-64 min-w-[var(--anchor-width)] overflow-y-auto rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-900/10 outline-none">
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
        "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none transition data-[highlighted]:bg-slate-100 data-[highlighted]:text-slate-900 data-[selected]:font-semibold data-[selected]:text-slate-900 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        className,
      )}
    >
      <BaseSelect.ItemText>{children}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className="text-indigo-600">
        <Check className="h-3.5 w-3.5" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}

export function SelectGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <BaseSelect.Group>
      <BaseSelect.GroupLabel className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
        {label}
      </BaseSelect.GroupLabel>
      {children}
    </BaseSelect.Group>
  );
}

export { BaseSelect };
