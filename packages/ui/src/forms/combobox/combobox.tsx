import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import {
  IconCheck as Check,
  IconChevronDown as ChevronDown,
  IconLoader2 as Loader2,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { cn } from "#utils";

export interface ComboboxOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  /** Displays a loading indicator while server-side options are being fetched. */
  loading?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  value?: string | null;
  defaultValue?: string | null;
  /** `"client"` filters `options` locally (bounded config data); `"server"` disables local filtering for async/paginated user data. */
  filterMode?: "client" | "server";
  placeholder?: string;
  emptyMessage?: string;
  loadingMessage?: string;
  id?: string;
  name?: string;
  inputClassName?: string;
  "aria-label"?: string;
  className?: string;
  options: ComboboxOption[];
  /** Preserves the currently selected option when server-side search results replace `options`. */
  selectedOption?: ComboboxOption | null;
  leadingContent?: ReactNode;
  onValueChange?: (value: string | null) => void;
  /** Called when the user types in the search input (use with `filterMode="server"` for large datasets). */
  onInputValueChange?: (query: string) => void;
}

function resolveSelectedOption(
  value: string | null | undefined,
  options: readonly ComboboxOption[],
  selectedOption?: ComboboxOption | null,
): ComboboxOption | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  const matched = options.find((option) => option.value === value);

  if (matched) {
    return matched;
  }

  if (selectedOption && selectedOption.value === value) {
    return selectedOption;
  }

  return null;
}

export function Combobox({
  loading = false,
  disabled,
  invalid,
  value,
  defaultValue,
  filterMode = "client",
  placeholder = "Search...",
  emptyMessage = "No results found.",
  loadingMessage = "Searching...",
  id,
  name,
  inputClassName,
  "aria-label": ariaLabel,
  className,
  options,
  selectedOption,
  leadingContent,
  onValueChange,
  onInputValueChange,
}: ComboboxProps) {
  const resolvedValue = resolveSelectedOption(value, options, selectedOption);
  const [anchorElement, setAnchorElement] = useState<HTMLDivElement | null>(null);
  const [anchorWidth, setAnchorWidth] = useState<number>();

  useEffect(() => {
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
          "relative flex w-full items-center rounded-xl bg-surface-subtle ring-1 ring-border focus-within:bg-surface focus-within:ring-2 focus-within:ring-ring data-[invalid]:ring-danger",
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
            "h-9 w-full bg-transparent pr-8 pl-3.5 text-sm text-fg outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed disabled:opacity-50",
            inputClassName,
          )}
        />
        <BaseCombobox.Trigger
          aria-label="Toggle options"
          className="absolute right-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg text-fg-subtle hover:bg-surface-muted hover:text-fg"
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
          <BaseCombobox.Popup className="max-h-64 w-full overflow-y-auto rounded-xl bg-surface p-1.5 shadow-xl ring-1 ring-border outline-none">
            <BaseCombobox.Empty className="px-3 py-2 text-xs text-fg-subtle">
              {loading ? loadingMessage : emptyMessage}
            </BaseCombobox.Empty>
            <BaseCombobox.List>
              {(item: ComboboxOption) => (
                <BaseCombobox.Item
                  key={item.value}
                  value={item}
                  disabled={item.disabled}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-fg outline-none transition data-[highlighted]:bg-surface-muted data-[highlighted]:text-fg data-[selected]:font-semibold data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40"
                >
                  <span>{item.label}</span>
                  <BaseCombobox.ItemIndicator className="text-accent">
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
