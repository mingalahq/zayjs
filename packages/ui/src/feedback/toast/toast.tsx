import { Toast as BaseToast } from "@base-ui/react/toast";
import {
  IconCircleCheck as CheckCircle2,
  IconInfoCircle as Info,
  IconLoader2 as Loader2,
  IconAlertTriangle as TriangleAlert,
  IconX as X,
  IconCircleX as XCircle,
} from "@tabler/icons-react";
import { createContext, useContext, useMemo, useState } from "react";
import { cn } from "#utils";
import type {
  ToastController,
  ToastOptions,
  ToastPosition,
  ToastPromiseMessage,
  ToastPromiseMessages,
  ToastProviderProps,
  ToastType,
} from "./types.js";

export const TOAST_TIMEOUTS: Record<ToastType, number> = {
  success: 4000,
  info: 4000,
  warning: 5000,
  error: 6000,
  loading: 0,
};

const POSITION_CLASSES: Record<ToastPosition, string> = {
  "top-center": "top-4 left-1/2 -translate-x-1/2 sm:top-5",
  "top-right": "top-4 right-4 sm:top-5 sm:right-5",
  "top-left": "top-4 left-4 sm:top-5 sm:left-5",
  "bottom-center": "bottom-4 left-1/2 -translate-x-1/2 sm:bottom-5",
  "bottom-right": "right-4 bottom-4 sm:right-5 sm:bottom-5",
  "bottom-left": "bottom-4 left-4 sm:bottom-5 sm:left-5",
};

interface ToastContextValue {
  activeDedupeMap: Map<string, string>;
  defaultTimeout?: number;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function resolveToastTimeout(type: ToastType, defaultTimeout: number | undefined): number {
  if (type === "loading") {
    return TOAST_TIMEOUTS.loading;
  }

  return defaultTimeout ?? TOAST_TIMEOUTS[type];
}

function normalizePromiseMessage<TArg>(
  spec: ToastPromiseMessage<TArg>,
  arg: TArg,
): { title: string; description?: string } {
  const resolved = typeof spec === "function" ? spec(arg) : spec;

  if (typeof resolved === "string") {
    return { title: resolved };
  }

  return resolved;
}

function buildDedupeKey(opts: ToastOptions): string {
  if (opts.dedupeKey) {
    return opts.dedupeKey;
  }

  return `${opts.type}::${opts.title}::${opts.description ?? ""}`;
}

function ToastViewportRenderer({ position }: { position: ToastPosition }) {
  const { toasts } = BaseToast.useToastManager();

  return (
    <BaseToast.Portal>
      <BaseToast.Viewport
        aria-label="Notifications"
        className={cn(
          "fixed z-60 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 outline-none",
          POSITION_CLASSES[position],
        )}
      >
        {toasts.map((t) => {
          const toastType = (t.type as ToastType | undefined) ?? "info";
          const isAlert = toastType === "error";

          return (
            <BaseToast.Root
              key={t.id}
              toast={t}
              role={isAlert ? "alert" : "status"}
              aria-live={isAlert ? "assertive" : "polite"}
              aria-atomic="true"
              className="flex items-start gap-3 rounded-2xl bg-[var(--zay-bg,#ffffff)] p-4 shadow-lg ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))]"
            >
              {toastType === "success" && (
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--zay-success,#059669)]"
                />
              )}
              {toastType === "error" && (
                <XCircle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--zay-danger,#e11d48)]"
                />
              )}
              {toastType === "warning" && (
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--zay-warning,#d97706)]"
                />
              )}
              {toastType === "info" && (
                <Info
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--zay-accent,#4f46e5)]"
                />
              )}
              {toastType === "loading" && (
                <Loader2
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[var(--zay-fg-muted,#64748b)]"
                />
              )}
              <div className="min-w-0 flex-1">
                {t.title && (
                  <BaseToast.Title className="text-sm font-semibold text-[var(--zay-fg,#0f172a)]">
                    {t.title}
                  </BaseToast.Title>
                )}
                {t.description && (
                  <BaseToast.Description className="mt-0.5 text-xs text-[var(--zay-fg-muted,#64748b)]">
                    {t.description}
                  </BaseToast.Description>
                )}
              </div>
              <BaseToast.Close
                aria-label="Dismiss notification"
                className="cursor-pointer rounded-lg p-1 text-[var(--zay-fg-subtle,#94a3b8)] hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg-muted,#475569)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </BaseToast.Close>
            </BaseToast.Root>
          );
        })}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  );
}

export function ToastProvider({ children, position = "top-center", timeout }: ToastProviderProps) {
  const [activeDedupeMap] = useState(() => new Map<string, string>());
  const contextValue = useMemo(
    () => ({ activeDedupeMap, defaultTimeout: timeout }),
    [activeDedupeMap, timeout],
  );

  return (
    <ToastContext.Provider value={contextValue}>
      <BaseToast.Provider timeout={timeout}>
        {children}
        <ToastViewportRenderer position={position} />
      </BaseToast.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): { toast: ToastController } {
  const manager = BaseToast.useToastManager();
  const context = useContext(ToastContext);
  const activeDedupeMap = context?.activeDedupeMap;
  const defaultTimeout = context?.defaultTimeout;

  const toast = useMemo<ToastController>(() => {
    const emit = (opts: ToastOptions): string => {
      const dedupeKey = buildDedupeKey(opts);
      const existingId = activeDedupeMap?.get(dedupeKey);

      if (existingId) {
        return existingId;
      }

      const id = manager.add({
        title: opts.title,
        description: opts.description,
        type: opts.type,
        timeout: opts.timeout ?? resolveToastTimeout(opts.type, defaultTimeout),
        onRemove: () => {
          if (activeDedupeMap?.get(dedupeKey) === id) {
            activeDedupeMap.delete(dedupeKey);
          }
        },
      });

      activeDedupeMap?.set(dedupeKey, id);

      return id;
    };

    const controller = ((opts: ToastOptions) => emit(opts)) as ToastController;

    controller.success = (message, options) =>
      emit({ type: "success", title: message, ...options });

    controller.error = (message, options) => emit({ type: "error", title: message, ...options });

    controller.warning = (message, options) =>
      emit({ type: "warning", title: message, ...options });

    controller.info = (message, options) => emit({ type: "info", title: message, ...options });

    controller.loading = (message, options) =>
      emit({ type: "loading", title: message, timeout: 0, ...options });

    controller.dismiss = (id: string) => {
      if (activeDedupeMap) {
        for (const [key, trackedId] of activeDedupeMap.entries()) {
          if (trackedId === id) {
            activeDedupeMap.delete(key);
          }
        }
      }

      manager.close(id);
    };

    controller.promise = async <T,>(
      promise: Promise<T>,
      messages: ToastPromiseMessages<T>,
    ): Promise<T> => {
      const loadingSpec =
        typeof messages.loading === "string" ? { title: messages.loading } : messages.loading;
      const toastId = controller.loading(loadingSpec.title, {
        description: loadingSpec.description,
      });

      try {
        const result = await promise;
        const successSpec = normalizePromiseMessage(messages.success, result);
        manager.update(toastId, {
          type: "success",
          title: successSpec.title,
          description: successSpec.description,
          timeout: resolveToastTimeout("success", defaultTimeout),
        });

        return result;
      } catch (err) {
        const errorSpec = normalizePromiseMessage(messages.error, err);
        manager.update(toastId, {
          type: "error",
          title: errorSpec.title,
          description: errorSpec.description,
          timeout: resolveToastTimeout("error", defaultTimeout),
        });

        throw err;
      }
    };

    return controller;
  }, [manager, activeDedupeMap, defaultTimeout]);

  return { toast };
}
