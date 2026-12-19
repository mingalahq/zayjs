import { IconAlertTriangle as AlertTriangle } from "@tabler/icons-react";
import { Button, DialogModal } from "@zay/ui";

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
}

/**
 * Reusable confirmation dialog for destructive financial, security, and delete actions.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  loading = false,
}: ConfirmDialogProps) {
  return (
    <DialogModal open={open} onClose={onClose} ariaLabel={title} className="max-w-md">
      <div className="p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          {variant === "danger" && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-semibold text-[var(--zay-fg,#0f172a)]">{title}</h2>
            <p className="text-xs leading-relaxed text-[var(--zay-fg-muted,#64748b)]">
              {description}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 sm:px-6">
        <Button variant="secondary" onClick={onClose} disabled={loading}>
          {cancelLabel}
        </Button>
        <Button
          variant={variant}
          loading={loading}
          onClick={() => {
            void onConfirm();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </DialogModal>
  );
}
