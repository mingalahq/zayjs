import { Button, DialogModal } from "@zay/ui";

interface ConfirmDialogProps {
  open: boolean;
  loading?: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

/**
 * Reusable confirmation dialog for destructive financial, security, and delete actions.
 */
export function ConfirmDialog({
  open,
  loading = false,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <DialogModal open={open} onClose={onClose} ariaLabel={title} className="max-w-md">
      <div className="space-y-1 p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[var(--zay-fg,#0f172a)]">{title}</h2>
        <p className="text-xs leading-relaxed text-[var(--zay-fg-muted,#64748b)]">{description}</p>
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
