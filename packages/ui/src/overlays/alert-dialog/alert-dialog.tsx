import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";
import {
  type ComponentPropsWithoutRef,
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { Button, type ButtonVariant } from "#primitives/button/button";
import { cn } from "#utils";

export interface AlertDialogProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export function AlertDialog({ open, defaultOpen, onOpenChange, children }: AlertDialogProps) {
  return (
    <BaseAlertDialog.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {children}
    </BaseAlertDialog.Root>
  );
}

export const AlertDialogTrigger = BaseAlertDialog.Trigger;
export const AlertDialogCancel = BaseAlertDialog.Close;

export const AlertDialogContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function AlertDialogContent({ className, children, ...props }, ref) {
    return (
      <BaseAlertDialog.Portal>
        <BaseAlertDialog.Backdrop className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px]" />
        <BaseAlertDialog.Popup
          ref={ref}
          className={cn(
            "fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl text-[var(--zay-fg,inherit)] bg-[var(--zay-bg,#ffffff)] p-6 shadow-2xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none",
            className,
          )}
          {...props}
        >
          {children}
        </BaseAlertDialog.Popup>
      </BaseAlertDialog.Portal>
    );
  },
);

export function AlertDialogHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("space-y-1.5", className)} {...props} />;
}

export function AlertDialogTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <BaseAlertDialog.Title
      className={cn("text-base font-semibold text-[var(--zay-fg,#0f172a)]", className)}
      {...props}
    />
  );
}

export function AlertDialogDescription({
  className,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <BaseAlertDialog.Description
      className={cn("text-sm text-[var(--zay-fg-muted,#64748b)]", className)}
      {...props}
    />
  );
}

export function AlertDialogFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("mt-6 flex flex-wrap items-center justify-end gap-2", className)}
      {...props}
    />
  );
}

export interface AlertDialogActionProps extends ComponentPropsWithoutRef<typeof Button> {
  variant?: ButtonVariant;
}

export const AlertDialogAction = forwardRef<HTMLButtonElement, AlertDialogActionProps>(
  function AlertDialogAction({ variant = "primary", ...props }, ref) {
    return <BaseAlertDialog.Close render={<Button ref={ref} variant={variant} {...props} />} />;
  },
);
