import { IconCheck as Check, IconSearch as Search } from "@tabler/icons-react";
import { cn } from "@zay/ui";
import { useEffect, useId, useMemo, useState } from "react";
import type { DataTableSelectFilterDefinition } from "../DataTableFilters";
import { FilterChipShell } from "./FilterChipShell";

export function SelectFilterChip({
  autoOpen,
  value,
  definition,
  onSelect,
  onRemove,
  onAutoOpenHandled,
}: {
  autoOpen: boolean;
  value: string;
  definition: DataTableSelectFilterDefinition;
  onSelect: (nextValue: string) => void;
  onRemove: () => void;
  onAutoOpenHandled: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const searchInputId = useId();

  useEffect(() => {
    if (!autoOpen) {
      return;
    }

    const frameId = requestAnimationFrame(() => {
      setOpen(true);
      onAutoOpenHandled();
    });

    return () => cancelAnimationFrame(frameId);
  }, [autoOpen, onAutoOpenHandled]);

  const selectedOption = definition.options.find((opt) => opt.value === value);
  const showSearch = definition.searchable ?? definition.options.length > 5;

  const filteredOptions = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return definition.options;
    }

    return definition.options.filter((opt) => opt.label.toLowerCase().includes(query));
  }, [definition.options, search]);

  return (
    <FilterChipShell
      label={definition.label}
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setSearch("");
        }
      }}
      onRemove={onRemove}
      triggerContent={
        <>
          <span className="px-2.5 py-1 font-medium text-slate-600">{definition.label}</span>
          {selectedOption && (
            <>
              <span className="border-l border-slate-200/80 px-2 py-1 text-slate-400">is</span>
              <span className="max-w-[160px] truncate border-l border-slate-200/80 px-2.5 py-1 font-medium text-slate-900">
                {selectedOption.label}
              </span>
            </>
          )}
        </>
      }
    >
      {showSearch && (
        <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <label htmlFor={searchInputId} className="sr-only">
            Search {definition.label}
          </label>
          <input
            id={searchInputId}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={definition.searchPlaceholder ?? "Search"}
            className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 outline-none"
          />
        </div>
      )}
      <div className="max-h-60 overflow-y-auto p-1.5">
        {filteredOptions.length === 0 ? (
          <p className="px-2.5 py-4 text-center text-xs text-slate-400">No matches found</p>
        ) : (
          filteredOptions.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  onSelect(opt.value);
                  setOpen(false);
                  setSearch("");
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition",
                  isSelected
                    ? "bg-slate-100 font-medium text-slate-950"
                    : "text-slate-700 hover:bg-slate-50 hover:text-slate-950",
                )}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-slate-900" aria-hidden="true" />
                )}
              </button>
            );
          })
        )}
      </div>
    </FilterChipShell>
  );
}
