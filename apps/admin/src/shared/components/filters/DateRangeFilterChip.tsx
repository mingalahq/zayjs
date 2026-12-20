import { IconX as X } from "@tabler/icons-react";
import { cn, DatePicker, Popover, PopoverContent, PopoverTrigger } from "@zay/ui";
import { useEffect, useId, useState } from "react";
import {
  DATE_FILTER_PRESETS,
  type DateFilterPresetKey,
  formatDateFilterValueLabel,
  resolveDatePresetRange,
} from "@/shared/lib/date-filters";
import type { DataTableDateRangeFilterDefinition } from "../DataTableFilterBar";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function DateRangeFilterChip({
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
  const [open, setOpen] = useState(false);
  const [showCustom, setShowCustom] = useState(
    preset === "custom" || Boolean(!preset && (after || before)),
  );
  const [fromDraft, setFromDraft] = useState(after);
  const [toDraft, setToDraft] = useState(before);
  const fromInputId = useId();
  const toInputId = useId();

  useEffect(() => {
    setFromDraft(after);
  }, [after]);

  useEffect(() => {
    setToDraft(before);
  }, [before]);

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
                <DatePicker
                  id={fromInputId}
                  value={fromDraft}
                  max={before || undefined}
                  placeholder="YYYY-MM-DD"
                  onValueChange={(nextValue) => {
                    setFromDraft(nextValue);
                    if (nextValue === "" || ISO_DATE_RE.test(nextValue)) {
                      onChange({
                        [`${definition.key}_preset`]: "custom",
                        [`${definition.key}_after`]: nextValue || null,
                      });
                    }
                  }}
                  className="h-8 py-1.5 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={toInputId} className="block text-[11px] font-medium text-slate-600">
                  To
                </label>
                <DatePicker
                  id={toInputId}
                  value={toDraft}
                  min={after || undefined}
                  placeholder="YYYY-MM-DD"
                  onValueChange={(nextValue) => {
                    setToDraft(nextValue);
                    if (nextValue === "" || ISO_DATE_RE.test(nextValue)) {
                      onChange({
                        [`${definition.key}_preset`]: "custom",
                        [`${definition.key}_before`]: nextValue || null,
                      });
                    }
                  }}
                  className="h-8 py-1.5 text-xs"
                />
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
