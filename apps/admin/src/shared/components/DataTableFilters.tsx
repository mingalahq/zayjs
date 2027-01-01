import { IconFilter as Filter } from "@tabler/icons-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@zay/ui";
import { useState } from "react";
import { DateRangeFilterChip } from "./filters/DateRangeFilterChip";
import { SelectFilterChip } from "./filters/SelectFilterChip";

interface DataTableFilterOption {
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

interface DataTableFiltersProps {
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

export function DataTableFilters({
  definitions,
  values,
  onChange,
  onClearAll,
}: DataTableFiltersProps) {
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

  const handleAddFilter = (key: string) => {
    setDraftKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
    setAutoOpenKey(key);
  };

  const handleRemoveFilter = (def: DataTableFilterDefinition) => {
    setDraftKeys((prev) => prev.filter((k) => k !== def.key));
    const updates: Record<string, null> = {};

    for (const queryKey of getDefinitionQueryKeys(def)) {
      updates[queryKey] = null;
    }

    onChange(updates);
  };

  const handleClearAll = () => {
    setDraftKeys([]);
    setAutoOpenKey(null);
    onClearAll();
  };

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
            render={<Button variant="outline" size="sm" className="h-7 rounded-lg px-2.5" />}
          >
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            Filter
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
