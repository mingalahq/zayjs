import { Checkbox } from "@zay/ui";
import { toggleSelectionId } from "../lib/product-mappers";

export interface ChecklistOption {
  id: string;
  label: string;
}

interface CheckboxOptionListProps {
  emptyMessage?: string;
  options: readonly ChecklistOption[];
  selectedIds: readonly string[];
  onChange: (nextIds: string[]) => void;
}

export function CheckboxOptionList({
  emptyMessage = "No options available.",
  options,
  selectedIds,
  onChange,
}: CheckboxOptionListProps) {
  if (options.length === 0) {
    return <p className="text-xs text-slate-400">{emptyMessage}</p>;
  }

  return (
    <div className="max-h-48 space-y-2 overflow-y-auto pt-1">
      {options.map((option) => (
        <div key={option.id} className="rounded-xl bg-slate-50 px-3 py-2">
          <Checkbox
            checked={selectedIds.includes(option.id)}
            label={<span className="font-medium">{option.label}</span>}
            onCheckedChange={(nextChecked) =>
              onChange(toggleSelectionId(selectedIds, option.id, Boolean(nextChecked)))
            }
          />
        </div>
      ))}
    </div>
  );
}
