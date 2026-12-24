import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import {
  IconCheck as Check,
  IconChevronDown as ChevronDown,
  IconLoader2 as Loader2,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useState } from "react";
import { cn } from "#utils";

export interface ComboboxOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  options: ComboboxOption[];
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
  /** Called when the user types in the search input (use with `filterMode="server"` for large datasets). */
  onInputValueChange?: (query: string) => void;
  /** `"client"` filters `options` locally (bounded config data); `"server"` disables local filtering for async/paginated user data. */
  filterMode?: "client" | "server";
  /** Displays a loading indicator while server-side options are being fetched. */
  loading?: boolean;
  /** Preserves the currently selected option when server-side search results replace `options`. */
  selectedOption?: ComboboxOption | null;
  leadingContent?: ReactNode;
  placeholder?: string;
  emptyMessage?: string;
  loadingMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  name?: string;
  inputClassName?: string;
  "aria-label"?: string;
  className?: string;
}

export function Combobox({
  options,
  value,
  defaultValue,
  onValueChange,
  onInputValueChange,
  filterMode = "client",
  loading = false,
  selectedOption,
  leadingContent,
  placeholder = "Search...",
  emptyMessage = "No results found.",
  loadingMessage = "Searching...",
  disabled,
  invalid,
  id,
  name,
  inputClassName,
  "aria-label": ariaLabel,
  className,
}: ComboboxProps) {
  const resolvedValue =
    value !== undefined
      ? (options.find((o) => o.value === value) ??
        (selectedOption && selectedOption.value === value ? selectedOption : null))
      : undefined;
  const [anchorElement, setAnchorElement] = useState<HTMLDivElement | null>(null);
  const [anchorWidth, setAnchorWidth] = useState<number>();

  useLayoutEffect(() => {
    if (!anchorElement) {
      return;
    }

    const updateAnchorWidth = () => setAnchorWidth(anchorElement.getBoundingClientRect().width);
    updateAnchorWidth();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const resizeObserver = new ResizeObserver(updateAnchorWidth);
    resizeObserver.observe(anchorElement);
    return () => resizeObserver.disconnect();
  }, [anchorElement]);

  return (
    <BaseCombobox.Root
      items={options}
      value={resolvedValue}
      defaultValue={
        defaultValue !== undefined
          ? (options.find((o) => o.value === defaultValue) ?? null)
          : undefined
      }
      filter={filterMode === "server" ? null : undefined}
      onInputValueChange={(nextQuery, details) => {
        if (details.reason === "input-change" || details.reason === "input-clear") {
          onInputValueChange?.(nextQuery);
        }
      }}
      onValueChange={(next) => {
        onValueChange?.(next ? next.value : null);
      }}
      itemToStringLabel={(item) => item?.label ?? ""}
      isItemEqualToValue={(a, b) => a.value === b.value}
      name={name}
      disabled={disabled}
    >
      <BaseCombobox.InputGroup
        ref={setAnchorElement}
        data-invalid={invalid ? "" : undefined}
        className={cn(
          "relative flex w-full items-center rounded-xl bg-[var(--zay-bg-subtle,#f8fafc)] ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] focus-within:bg-[var(--zay-bg,#ffffff)] focus-within:ring-2 focus-within:ring-[var(--zay-ring,#0f172a)] data-[invalid]:ring-[var(--zay-danger,#f43f5e)]",
          className,
        )}
      >
        {leadingContent}
        <BaseCombobox.Input
          id={id}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          className={cn(
            "h-9 w-full bg-transparent pr-8 pl-3.5 text-sm text-[var(--zay-fg,#0f172a)] outline-none placeholder:text-[var(--zay-fg-subtle,#94a3b8)] disabled:cursor-not-allowed disabled:opacity-50",
            inputClassName,
          )}
        />
        <BaseCombobox.Trigger
          aria-label="Toggle options"
          className="absolute right-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg text-[var(--zay-fg-subtle,#94a3b8)] hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#334155)]"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </BaseCombobox.Trigger>
      </BaseCombobox.InputGroup>

      <BaseCombobox.Portal>
        <BaseCombobox.Positioner
          anchor={anchorElement}
          sideOffset={6}
          className="z-50 outline-none"
          style={anchorWidth ? { width: anchorWidth } : undefined}
        >
          <BaseCombobox.Popup className="max-h-64 w-full overflow-y-auto rounded-xl bg-[var(--zay-bg,#ffffff)] p-1.5 shadow-xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none">
            <BaseCombobox.Empty className="px-3 py-2 text-xs text-[var(--zay-fg-subtle,#94a3b8)]">
              {loading ? loadingMessage : emptyMessage}
            </BaseCombobox.Empty>
            <BaseCombobox.List>
              {(item: ComboboxOption) => (
                <BaseCombobox.Item
                  key={item.value}
                  value={item}
                  disabled={item.disabled}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--zay-fg,#334155)] outline-none transition data-[highlighted]:bg-[var(--zay-bg-muted,#f1f5f9)] data-[highlighted]:text-[var(--zay-fg,#0f172a)] data-[selected]:font-semibold data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40"
                >
                  <span>{item.label}</span>
                  <BaseCombobox.ItemIndicator className="text-[var(--zay-accent,#4f46e5)]">
                    <Check className="h-3.5 w-3.5" />
                  </BaseCombobox.ItemIndicator>
                </BaseCombobox.Item>
              )}
            </BaseCombobox.List>
          </BaseCombobox.Popup>
        </BaseCombobox.Positioner>
      </BaseCombobox.Portal>
    </BaseCombobox.Root>
  );
}
