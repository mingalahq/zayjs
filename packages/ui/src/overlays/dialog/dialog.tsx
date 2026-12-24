import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { IconX as X } from "@tabler/icons-react";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface DialogProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export function Dialog({ open, defaultOpen, onOpenChange, children }: DialogProps) {
  return (
    <BaseDialog.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {children}
    </BaseDialog.Root>
  );
}

export const DialogTrigger = BaseDialog.Trigger;
export const DialogClose = BaseDialog.Close;

export interface DialogContentProps extends HTMLAttributes<HTMLDivElement> {
  showCloseButton?: boolean;
}

export const DialogContent = forwardRef<HTMLDivElement, DialogContentProps>(function DialogContent(
  { className, children, showCloseButton = true, ...props },
  ref,
) {
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[2px] transition-opacity" />
      <BaseDialog.Popup
        ref={ref}
        className={cn(
          "fixed top-10 left-1/2 z-50 max-h-[calc(100dvh-5rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-y-auto rounded-2xl bg-[var(--zay-bg,#ffffff)] p-6 text-[var(--zay-fg,#0f172a)] shadow-2xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none sm:top-24",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <BaseDialog.Close
            aria-label="Close dialog"
            className="absolute top-4 right-4 cursor-pointer rounded-xl p-1.5 text-[var(--zay-fg-subtle,#94a3b8)] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#334155)]"
          >
            <X className="h-4 w-4" />
          </BaseDialog.Close>
        )}
      </BaseDialog.Popup>
    </BaseDialog.Portal>
  );
});

export function DialogHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mb-4 space-y-1 pr-8", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <BaseDialog.Title
      className={cn("text-base font-semibold text-[var(--zay-fg,#0f172a)]", className)}
      {...props}
    />
  );
}

export function DialogDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <BaseDialog.Description
      className={cn("text-xs text-[var(--zay-fg-muted,#64748b)]", className)}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("mt-6 flex flex-wrap items-center justify-end gap-2", className)}
      {...props}
    />
  );
}

export interface DialogModalProps {
  open: boolean;
  onClose: () => void;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Backward-compatible modal wrapper preserved for existing Admin & Storefront consumers.
 */
export function DialogModal({ open, onClose, ariaLabel, className, children }: DialogModalProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[2px]" />
        <BaseDialog.Popup
          aria-label={ariaLabel}
          className={cn(
            "fixed top-10 left-1/2 z-50 max-h-[calc(100dvh-5rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-y-auto rounded-2xl text-[var(--zay-fg,inherit)] bg-[var(--zay-bg,#ffffff)] shadow-2xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none sm:top-24",
            className,
          )}
        >
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

export { BaseDialog };
