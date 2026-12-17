import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { IconX as X } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { cn } from "#utils";

export type DrawerSide = "right" | "left" | "top" | "bottom";

export interface DrawerProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
  side?: DrawerSide;
  className?: string;
}

const SIDE_CLASSES: Record<DrawerSide, string> = {
  right: "inset-y-0 right-0 h-full w-full",
  left: "inset-y-0 left-0 h-full w-full",
  top: "inset-x-0 top-0 w-full max-h-[85dvh]",
  bottom: "inset-x-0 bottom-0 w-full max-h-[85dvh]",
};

export function Drawer({
  open,
  defaultOpen,
  onOpenChange,
  onClose,
  title,
  description,
  children,
  footer,
  width = "max-w-lg",
  side = "right",
  className,
}: DrawerProps) {
  const isHorizontal = side === "left" || side === "right";

  return (
    <BaseDialog.Root
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={(next) => {
        onOpenChange?.(next);

        if (!next) {
          onClose?.();
        }
      }}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-slate-900/25 backdrop-blur-[2px] transition-opacity" />
        <BaseDialog.Popup
          className={cn(
            "fixed z-50 flex flex-col bg-[var(--zay-bg,#ffffff)] text-[var(--zay-fg,#0f172a)] shadow-2xl outline-none",
            SIDE_CLASSES[side],
            isHorizontal && width,
            className,
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--zay-border-subtle,rgba(15,23,42,0.06))] px-4 py-4 sm:px-6 sm:py-5">
            <div className="min-w-0">
              <BaseDialog.Title className="text-base font-semibold text-[var(--zay-fg,#0f172a)]">
                {title}
              </BaseDialog.Title>
              {description && (
                <BaseDialog.Description className="mt-0.5 text-xs text-[var(--zay-fg-muted,#64748b)]">
                  {description}
                </BaseDialog.Description>
              )}
            </div>
            <BaseDialog.Close
              aria-label="Close drawer"
              className="cursor-pointer rounded-xl p-1.5 text-[var(--zay-fg-subtle,#94a3b8)] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)]"
            >
              <X className="h-4 w-4" />
            </BaseDialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>
          {footer && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--zay-border-subtle,rgba(15,23,42,0.06))] bg-[var(--zay-bg-subtle,#f8fafc)] px-4 py-3.5 sm:px-6 sm:py-4">
              {footer}
            </div>
          )}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
