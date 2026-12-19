import {
  IconCalendar as Calendar,
  IconCheck as Check,
  IconSearch as Search,
  IconX as X,
} from "@tabler/icons-react";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@zay/ui";
import { useEffect, useId, useMemo, useState } from "react";
import {
  DATE_FILTER_PRESETS,
  type DateFilterPresetKey,
  formatDateFilterValueLabel,
  resolveDatePresetRange,
} from "@/shared/lib/date-filters";

export interface DataTableFilterOption {
  value: string;
  label: string;
}

export interface DataTableSelectFilterDefinition {
  key: string;
  label: string;
  type: "select";
  options: readonly DataTableFilterOption[];
  searchable?: boolean;
  searchPlaceholder?: string;
}

export interface DataTableDateRangeFilterDefinition {
  key: string;
  label: string;
  type: "date-range";
}

export type DataTableFilterDefinition =
  | DataTableSelectFilterDefinition
  | DataTableDateRangeFilterDefinition;

export interface DataTableFilterBarProps {
  definitions: readonly DataTableFilterDefinition[];
  values: Record<string, string>;
  onChange: (updates: Record<string, string | null>) => void;
  onClearAll: () => void;
}

function getDefinitionQueryKeys(def: DataTableFilterDefinition): string[] {
  if (def.type === "date-range") {
    return [`${def.key}_preset`, `${def.key}_after`, `${def.key}_before`];
  }

  return [def.key];
}

function isDefinitionActive(
  def: DataTableFilterDefinition,
  values: Record<string, string>,
): boolean {
  return getDefinitionQueryKeys(def).some((key) => Boolean(values[key]));
}

function SelectFilterChip({
  definition,
  value,
  autoOpen,
  onSelect,
  onRemove,
  onAutoOpenHandled,
}: {
  definition: DataTableSelectFilterDefinition;
  value: string;
  autoOpen: boolean;
  onSelect: (nextValue: string) => void;
  onRemove: () => void;
  onAutoOpenHandled: () => void;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [search, setSearch] = useState("");
  const searchInputId = useId();

  useEffect(() => {
    if (autoOpen) {
      setOpen(true);
      onAutoOpenHandled();
    }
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
    <div className="inline-flex h-7 items-stretch overflow-hidden rounded-lg border border-slate-200/90 bg-white text-xs shadow-2xs">
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) {
            setSearch("");
          }
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              className="inline-flex cursor-pointer items-center transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
            />
          }
        >
          <span className="px-2.5 py-1 font-medium text-slate-600">{definition.label}</span>
          {selectedOption && (
            <>
              <span className="border-l border-slate-200/80 px-2 py-1 text-slate-400">is</span>
              <span className="max-w-[160px] truncate border-l border-slate-200/80 px-2.5 py-1 font-medium text-slate-900">
                {selectedOption.label}
              </span>
            </>
          )}
        </PopoverTrigger>
        <PopoverContent side="bottom" align="start" sideOffset={6} className="w-64 p-0">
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
        </PopoverContent>
      </Popover>

      <button
        type="button"
        aria-label={`Remove ${definition.label} filter`}
        onClick={onRemove}
        className="inline-flex cursor-pointer items-center border-l border-slate-200/80 px-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}

function DateRangeFilterChip({
  definition,
  preset,
  after,
  before,
  autoOpen,
  onChange,
  onRemove,
  onAutoOpenHandled,
}: {
  definition: DataTableDateRangeFilterDefinition;
  preset: string;
  after: string;
  before: string;
  autoOpen: boolean;
  onChange: (updates: Record<string, string | null>) => void;
  onRemove: () => void;
  onAutoOpenHandled: () => void;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [showCustom, setShowCustom] = useState(
    preset === "custom" || Boolean(!preset && (after || before)),
  );
  const fromInputId = useId();
  const toInputId = useId();

  useEffect(() => {
    if (autoOpen) {
      setOpen(true);
      onAutoOpenHandled();
    }
  }, [autoOpen, onAutoOpenHandled]);

  useEffect(() => {
    if (preset === "custom") {
      setShowCustom(true);
    }
  }, [preset]);

  const valueLabel = formatDateFilterValueLabel(preset, after, before);
  const activePresetKey: DateFilterPresetKey | "" =
    showCustom || preset === "custom"
      ? "custom"
      : ((DATE_FILTER_PRESETS.find((p) => p.key === preset)?.key ?? "") as
          | DateFilterPresetKey
          | "");

  function handlePresetSelect(nextPreset: DateFilterPresetKey) {
    if (nextPreset === "custom") {
      setShowCustom(true);
      onChange({
        [`${definition.key}_preset`]: "custom",
        [`${definition.key}_after`]: after || null,
        [`${definition.key}_before`]: before || null,
      });
      return;
    }

    setShowCustom(false);
    const range = resolveDatePresetRange(nextPreset);
    onChange({
      [`${definition.key}_preset`]: nextPreset,
      [`${definition.key}_after`]: range.after,
      [`${definition.key}_before`]: range.before,
    });
    setOpen(false);
  }

  return (
    <div className="inline-flex h-7 items-stretch overflow-hidden rounded-lg border border-slate-200/90 bg-white text-xs shadow-2xs">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="inline-flex cursor-pointer items-center transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
            />
          }
        >
          <span className="px-2.5 py-1 font-medium text-slate-600">{definition.label}</span>
          {valueLabel && (
            <span className="max-w-[180px] truncate border-l border-slate-200/80 px-2.5 py-1 font-medium text-slate-900">
              {valueLabel}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent side="bottom" align="start" sideOffset={6} className="w-64 p-0">
          <div className="p-1.5">
            {DATE_FILTER_PRESETS.map((option) => {
              const isSelected = activePresetKey === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handlePresetSelect(option.key)}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition",
                    isSelected
                      ? "bg-slate-100 font-medium text-slate-950"
                      : "text-slate-700 hover:bg-slate-50 hover:text-slate-950",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 shrink-0 rounded-full",
                      isSelected ? "bg-slate-900" : "bg-transparent",
                    )}
                    aria-hidden="true"
                  />
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>

          {showCustom && (
            <div className="space-y-2.5 border-t border-slate-100 p-3">
              <div className="space-y-1">
                <label
                  htmlFor={fromInputId}
                  className="block text-[11px] font-medium text-slate-600"
                >
                  From
                </label>
                <div className="relative flex items-center">
                  <Calendar
                    className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id={fromInputId}
                    type="date"
                    value={after}
                    onChange={(e) =>
                      onChange({
                        [`${definition.key}_preset`]: "custom",
                        [`${definition.key}_after`]: e.target.value || null,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-2.5 pl-8 text-xs text-slate-900 outline-none transition focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor={toInputId} className="block text-[11px] font-medium text-slate-600">
                  To
                </label>
                <div className="relative flex items-center">
                  <Calendar
                    className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id={toInputId}
                    type="date"
                    value={before}
                    min={after || undefined}
                    onChange={(e) =>
                      onChange({
                        [`${definition.key}_preset`]: "custom",
                        [`${definition.key}_before`]: e.target.value || null,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-2.5 pl-8 text-xs text-slate-900 outline-none transition focus:border-slate-900"
                  />
                </div>
              </div>
            </div>
          )}
        </PopoverContent>
      </Popover>

      <button
        type="button"
        aria-label={`Remove ${definition.label} filter`}
        onClick={onRemove}
        className="inline-flex cursor-pointer items-center border-l border-slate-200/80 px-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}

export function DataTableFilterBar({
  definitions,
  values,
  onChange,
  onClearAll,
}: DataTableFilterBarProps) {
  const [draftKeys, setDraftKeys] = useState<string[]>([]);
  const [autoOpenKey, setAutoOpenKey] = useState<string | null>(null);

  const visibleDefinitions = definitions.filter(
    (def) => isDefinitionActive(def, values) || draftKeys.includes(def.key),
  );
  const availableDefinitions = definitions.filter(
    (def) => !visibleDefinitions.some((visible) => visible.key === def.key),
  );
  const hasAnyActive =
    definitions.some((def) => isDefinitionActive(def, values)) || draftKeys.length > 0;

  function handleAddFilter(key: string) {
    setDraftKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
    setAutoOpenKey(key);
  }

  function handleRemoveFilter(def: DataTableFilterDefinition) {
    setDraftKeys((prev) => prev.filter((k) => k !== def.key));
    const updates: Record<string, null> = {};

    for (const queryKey of getDefinitionQueryKeys(def)) {
      updates[queryKey] = null;
    }

    onChange(updates);
  }

  function handleClearAll() {
    setDraftKeys([]);
    setAutoOpenKey(null);
    onClearAll();
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visibleDefinitions.map((def) => {
        if (def.type === "date-range") {
          return (
            <DateRangeFilterChip
              key={def.key}
              definition={def}
              preset={values[`${def.key}_preset`] ?? ""}
              after={values[`${def.key}_after`] ?? ""}
              before={values[`${def.key}_before`] ?? ""}
              autoOpen={autoOpenKey === def.key}
              onChange={(updates) => {
                setDraftKeys((prev) => prev.filter((k) => k !== def.key));
                onChange(updates);
              }}
              onRemove={() => handleRemoveFilter(def)}
              onAutoOpenHandled={() => setAutoOpenKey(null)}
            />
          );
        }

        return (
          <SelectFilterChip
            key={def.key}
            definition={def}
            value={values[def.key] ?? ""}
            autoOpen={autoOpenKey === def.key}
            onSelect={(nextValue) => {
              setDraftKeys((prev) => prev.filter((k) => k !== def.key));
              onChange({ [def.key]: nextValue });
            }}
            onRemove={() => handleRemoveFilter(def)}
            onAutoOpenHandled={() => setAutoOpenKey(null)}
          />
        );
      })}

      {availableDefinitions.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              />
            }
          >
            Add filter
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            {availableDefinitions.map((def) => (
              <DropdownMenuItem key={def.key} onSelect={() => handleAddFilter(def.key)}>
                {def.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {hasAnyActive && (
        <button
          type="button"
          onClick={handleClearAll}
          className="ml-1 cursor-pointer text-xs font-medium text-slate-500 transition hover:text-slate-900"
        >
          Clear all
        </button>
      )}
    </div>
  );
}
