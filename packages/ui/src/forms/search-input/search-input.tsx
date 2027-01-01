import { IconSearch as Search, IconX as X } from "@tabler/icons-react";
import { forwardRef, type InputHTMLAttributes, useCallback, useRef } from "react";
import { CONTROL_BASE_CLASSES } from "#primitives/input/input";
import { cn } from "#utils";

export type SearchInputSize = "sm" | "md";

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "size"> {
  value: string;
  onValueChange: (value: string) => void;
  size?: SearchInputSize;
  clearLabel?: string;
  containerClassName?: string;
}

const INPUT_SIZE_CLASSES: Record<SearchInputSize, string> = {
  sm: "h-8 rounded-xl py-1.5 pr-8 pl-8 text-xs",
  md: "h-9 rounded-full py-2 pr-9 pl-9 text-sm",
};

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  {
    value,
    onValueChange,
    size = "sm",
    clearLabel = "Clear search",
    placeholder = "Search...",
    className,
    containerClassName,
    disabled,
    readOnly,
    ...props
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const setInputRef = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;

      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref],
  );

  const clearValue = () => {
    onValueChange("");
    inputRef.current?.focus();
  };

  return (
    <div className={cn("relative min-w-0", containerClassName)}>
      <Search
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-1/2 text-fg-subtle",
          size === "sm" ? "left-3 h-3.5 w-3.5" : "left-3.5 h-4 w-4",
        )}
      />
      <input
        ref={setInputRef}
        type="search"
        disabled={disabled}
        readOnly={readOnly}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        placeholder={placeholder}
        className={cn(
          CONTROL_BASE_CLASSES,
          "[&::-webkit-search-cancel-button]:hidden",
          INPUT_SIZE_CLASSES[size],
          className,
        )}
        {...props}
      />
      {value && !disabled && !readOnly && (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={clearValue}
          className="absolute top-1/2 right-1.5 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-fg-subtle transition hover:bg-surface-muted hover:text-fg"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </div>
  );
});
