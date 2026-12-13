import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  /**
   * Optional async action executed while the dialog displays a loading state.
   * When provided, the dialog closes automatically on success and stays safe on error.
   */
  onConfirm?: () => void | Promise<void>;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((nextOptions) => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }

    setLoading(false);
    setOptions(nextOptions);

    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const handleClose = useCallback(() => {
    if (loading) {
      return;
    }

    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolve?.(false);
  }, [loading]);

  const handleConfirm = useCallback(async () => {
    const activeOptions = options;

    if (!activeOptions) {
      return;
    }

    if (activeOptions.onConfirm) {
      setLoading(true);

      try {
        await activeOptions.onConfirm();
        const resolve = resolverRef.current;
        resolverRef.current = null;
        setOptions(null);
        resolve?.(true);
      } catch {
        // Mutation errors are surfaced by the caller's onError toast
      } finally {
        setLoading(false);
      }

      return;
    }

    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolve?.(true);
  }, [options]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        open={Boolean(options)}
        onClose={handleClose}
        onConfirm={handleConfirm}
        title={options?.title ?? ""}
        description={options?.description ?? ""}
        confirmLabel={options?.confirmLabel}
        cancelLabel={options?.cancelLabel}
        variant={options?.variant}
        loading={loading}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);

  if (!ctx) {
    throw new Error("useConfirm must be used within a ConfirmProvider");
  }

  return ctx;
}
