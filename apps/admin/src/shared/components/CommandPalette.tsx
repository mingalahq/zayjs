import { IconSearch as Search } from "@tabler/icons-react";
import { hasPermissionMatch, useAdminRoutes, useRbac } from "@zay/admin-sdk";
import { DialogModal } from "@zay/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { COMMAND_PALETTE_ITEMS } from "./layout/navigation";

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { permissions } = useRbac();

  const pluginRoutes = useAdminRoutes();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      inputRef.current?.focus();
    } else {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const coreItems = COMMAND_PALETTE_ITEMS.filter(
      (item) => !item.permission || hasPermissionMatch(permissions, item.permission),
    );
    const extensionItems = pluginRoutes.map((route) => ({
      label: route.label,
      path: route.path,
      group: "Extensions",
    }));
    const allowedItems = [...coreItems, ...extensionItems];
    const q = query.trim().toLowerCase();

    if (!q) {
      return allowedItems;
    }

    return allowedItems.filter((item) => `${item.label} ${item.group}`.toLowerCase().includes(q));
  }, [permissions, pluginRoutes, query]);

  const safeIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  const handleSelect = (path: string) => {
    navigate(path);
    setQuery("");
    onClose();
  };

  return (
    <DialogModal open={open} onClose={onClose} ariaLabel="Quick jump command palette">
      <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3.5">
        <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          aria-label="Jump to page or setting"
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (filtered.length === 0) {
              return;
            }

            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % filtered.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const chosen = filtered[safeIndex];

              if (chosen) {
                handleSelect(chosen.path);
              }
            }
          }}
          placeholder="Jump to page or setting..."
          className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        <kbd className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
          ESC
        </kbd>
      </div>

      <div className="max-h-80 overflow-y-auto p-2" role="listbox" aria-label="Navigation results">
        {filtered.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-slate-400">No matching pages</p>
        ) : (
          filtered.map((cmd, idx) => (
            <button
              key={cmd.path}
              type="button"
              role="option"
              aria-selected={idx === safeIndex}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => handleSelect(cmd.path)}
              className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition ${
                idx === safeIndex
                  ? "bg-slate-100 text-slate-900"
                  : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>{cmd.label}</span>
              <span className="text-xs text-slate-400">{cmd.group}</span>
            </button>
          ))
        )}
      </div>
    </DialogModal>
  );
}
