import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@zay/ui";
import { useState } from "react";
import { DateRangeFilterChip } from "./filters/DateRangeFilterChip";
import { SelectFilterChip } from "./filters/SelectFilterChip";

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
