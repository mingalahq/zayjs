import { IconX as X } from "@tabler/icons-react";
import { Combobox, type ComboboxOption } from "@zay/ui";
import { COUNTRY_OPTIONS, CURRENCY_OPTIONS } from "@zay/utils";
import { useMemo, useState } from "react";
import { useActiveCurrencies } from "@/features/products/hooks/useActiveCurrencies";

const ALL_CURRENCY_LABEL_MAP = new Map<string, string>(
  CURRENCY_OPTIONS.map((opt) => [opt.value.toLowerCase(), opt.label]),
);

const ALL_COUNTRY_LABEL_MAP = new Map<string, string>(
  COUNTRY_OPTIONS.map((opt) => [opt.value.toLowerCase(), opt.label]),
);

function formatCompactCurrencyLabel(code: string): string {
  const lower = code.trim().toLowerCase();
  const upper = lower.toUpperCase();
  const fullLabel = ALL_CURRENCY_LABEL_MAP.get(lower);
  const symbolMatch = fullLabel ? /\(([^)]+)\)\s*$/.exec(fullLabel) : null;
  const symbol = symbolMatch?.[1]?.trim();

  return symbol && symbol.toUpperCase() !== upper ? `${upper} (${symbol})` : upper;
}

function formatCountryOptionLabel(iso2: string): string {
  const lower = iso2.trim().toLowerCase();
  return ALL_COUNTRY_LABEL_MAP.get(lower) ?? lower.toUpperCase();
}

export function CurrencyCombobox({
  value,
  onChange,
  scope = "all",
  placeholder = "Search currency...",
  invalid,
  disabled,
  ariaLabel = "Currency",
}: {
  value: string;
  onChange: (nextCode: string) => void;
  scope?: "all" | "store";
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const normalizedValue = value.trim().toLowerCase();
  const extraCodes = useMemo(() => (normalizedValue ? [normalizedValue] : []), [normalizedValue]);
  const { currencies: storeCurrencies } = useActiveCurrencies(
    scope === "store" ? extraCodes : undefined,
    { enabled: scope === "store" },
  );

  const options = useMemo<ComboboxOption[]>(() => {
    if (scope === "store") {
      return storeCurrencies.map((c) => ({
        value: c.code,
        label: formatCompactCurrencyLabel(c.code),
      }));
    }

    const baseList: ComboboxOption[] = CURRENCY_OPTIONS.map((opt) => ({
      value: opt.value.toLowerCase(),
      label: formatCompactCurrencyLabel(opt.value),
    }));

    if (normalizedValue && !baseList.some((o) => o.value === normalizedValue)) {
      baseList.unshift({ value: normalizedValue, label: normalizedValue.toUpperCase() });
    }

    return baseList;
  }, [normalizedValue, scope, storeCurrencies]);

  return (
    <Combobox
      options={options}
      value={normalizedValue || null}
      onValueChange={(next) => onChange((next ?? "").toLowerCase())}
      placeholder={placeholder}
      emptyMessage="No matching currency."
      invalid={invalid}
      disabled={disabled}
      aria-label={ariaLabel}
    />
  );
}

export function CurrencyChipSelect({
  value,
  onChange,
  lockedCodes = [],
  placeholder = "Add currency...",
  ariaLabel = "Supported currencies",
}: {
  value: string[];
  onChange: (nextCodes: string[]) => void;
  lockedCodes?: string[];
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [pickerValue, setPickerValue] = useState<string | null>(null);

  const normalized = useMemo(
    () => Array.from(new Set(value.map((c) => c.trim().toLowerCase()).filter(Boolean))),
    [value],
  );

  const lockedSet = useMemo(
    () => new Set(lockedCodes.map((c) => c.trim().toLowerCase()).filter(Boolean)),
    [lockedCodes],
  );

  const availableOptions = useMemo<ComboboxOption[]>(() => {
    const selected = new Set(normalized);
    return CURRENCY_OPTIONS.filter((opt) => !selected.has(opt.value.toLowerCase())).map((opt) => ({
      value: opt.value.toLowerCase(),
      label: formatCompactCurrencyLabel(opt.value),
    }));
  }, [normalized]);

  const handleAdd = (code: string | null) => {
    if (!code) {
      return;
    }

    const lower = code.trim().toLowerCase();

    if (!lower || normalized.includes(lower)) {
      return;
    }

    onChange([...normalized, lower]);
    setPickerValue(null);
  };

  const handleRemove = (code: string) => {
    if (lockedSet.has(code)) {
      return;
    }

    onChange(normalized.filter((c) => c !== code));
  };

  return (
    <Combobox
      options={availableOptions}
      value={pickerValue}
      onValueChange={handleAdd}
      leadingContent={
        normalized.length > 0 ? (
          <div className="flex min-w-0 max-w-[65%] flex-nowrap gap-1.5 overflow-x-auto">
            {normalized.map((code) => {
              const isLocked = lockedSet.has(code);
              return (
                <span
                  key={code}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800"
                >
                  <span className="font-mono font-semibold uppercase">{code}</span>
                  {isLocked ? (
                    <span className="text-[10px] text-slate-500">default</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRemove(code)}
                      aria-label={`Remove ${code.toUpperCase()}`}
                      className="rounded p-0.5 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        ) : undefined
      }
      placeholder={placeholder}
      emptyMessage="All preset currencies selected."
      aria-label={ariaLabel}
      className="h-9 flex-nowrap gap-1.5 px-2.5 pr-9"
      inputClassName="h-8 min-w-0 w-auto flex-1 pl-1 pr-0"
    />
  );
}

export function CountryChipSelect({
  value,
  onChange,
  placeholder = "Add country...",
  ariaLabel = "Countries",
}: {
  value: string[];
  onChange: (nextCodes: string[]) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [pickerValue, setPickerValue] = useState<string | null>(null);

  const normalized = useMemo(
    () => Array.from(new Set(value.map((c) => c.trim().toLowerCase()).filter(Boolean))),
    [value],
  );

  const availableOptions = useMemo<ComboboxOption[]>(() => {
    const selected = new Set(normalized);
    return COUNTRY_OPTIONS.filter((opt) => !selected.has(opt.value.toLowerCase())).map((opt) => ({
      value: opt.value.toLowerCase(),
      label: opt.label,
    }));
  }, [normalized]);

  const handleAdd = (code: string | null) => {
    if (!code) {
      return;
    }

    const lower = code.trim().toLowerCase();

    if (!lower || normalized.includes(lower)) {
      return;
    }

    onChange([...normalized, lower]);
    setPickerValue(null);
  };

  const handleRemove = (code: string) => {
    onChange(normalized.filter((c) => c !== code));
  };

  return (
    <div className="space-y-2.5">
      {normalized.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {normalized.map((code) => (
            <span
              key={code}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800"
            >
              <span>{formatCountryOptionLabel(code)}</span>
              <button
                type="button"
                onClick={() => handleRemove(code)}
                aria-label={`Remove ${code.toUpperCase()}`}
                className="rounded p-0.5 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <Combobox
        options={availableOptions}
        value={pickerValue}
        onValueChange={handleAdd}
        placeholder={placeholder}
        emptyMessage="No matching country."
        aria-label={ariaLabel}
      />
    </div>
  );
}
