import { Toast as BaseToast } from "@base-ui/react/toast";
import { CheckCircle2, Info, Loader2, TriangleAlert, X, XCircle } from "lucide-react";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { cn } from "#utils";

export type ToastType = "success" | "error" | "warning" | "info" | "loading";

export type ToastPosition =
  | "top-center"
  | "top-right"
  | "top-left"
  | "bottom-center"
  | "bottom-right"
  | "bottom-left";

export interface ToastCallOptions {
  description?: string;
  timeout?: number;
  /** Optional key to prevent duplicate active toasts with the same meaning. */
  dedupeKey?: string;
}

export interface ToastOptions extends ToastCallOptions {
  type: ToastType;
  title: string;
}

export type ToastPromiseMessage<TArg = unknown> =
  | string
  | { title: string; description?: string }
  | ((value: TArg) => string | { title: string; description?: string });

export interface ToastPromiseMessages<T> {
  loading: string | { title: string; description?: string };
  success: ToastPromiseMessage<T>;
  error: ToastPromiseMessage<unknown>;
}

export interface ToastController {
  (opts: ToastOptions): string;
  success: (message: string, options?: ToastCallOptions) => string;
  error: (message: string, options?: ToastCallOptions) => string;
  warning: (message: string, options?: ToastCallOptions) => string;
  info: (message: string, options?: ToastCallOptions) => string;
  loading: (message: string, options?: ToastCallOptions) => string;
  dismiss: (id: string) => void;
  promise: <T>(promise: Promise<T>, messages: ToastPromiseMessages<T>) => Promise<T>;
}

export interface ToastProviderProps {
  children: ReactNode;
  position?: ToastPosition;
  timeout?: number;
}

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

const ToastDedupeContext = createContext<Map<string, string> | null>(null);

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
              className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-lg ring-1 ring-slate-900/10"
            >
              {toastType === "success" && (
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                />
              )}
              {toastType === "error" && (
                <XCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              )}
              {toastType === "warning" && (
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                />
              )}
              {toastType === "info" && (
                <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              )}
              {toastType === "loading" && (
                <Loader2
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-slate-500"
                />
              )}
              <div className="min-w-0 flex-1">
                {t.title && (
                  <BaseToast.Title className="text-sm font-semibold text-slate-900">
                    {t.title}
                  </BaseToast.Title>
                )}
                {t.description && (
                  <BaseToast.Description className="mt-0.5 text-xs text-slate-500">
                    {t.description}
                  </BaseToast.Description>
                )}
              </div>
              <BaseToast.Close
                aria-label="Dismiss notification"
                className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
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

export function ToastProvider({
  children,
  position = "top-center",
  timeout = 4000,
}: ToastProviderProps) {
  const [activeDedupeMap] = useState(() => new Map<string, string>());

  return (
    <ToastDedupeContext.Provider value={activeDedupeMap}>
      <BaseToast.Provider timeout={timeout}>
        {children}
        <ToastViewportRenderer position={position} />
      </BaseToast.Provider>
    </ToastDedupeContext.Provider>
  );
}

export function useToast(): { toast: ToastController } {
  const manager = BaseToast.useToastManager();
  const activeDedupeMap = useContext(ToastDedupeContext);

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
        timeout: opts.timeout ?? TOAST_TIMEOUTS[opts.type],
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
          timeout: TOAST_TIMEOUTS.success,
        });

        return result;
      } catch (err) {
        const errorSpec = normalizePromiseMessage(messages.error, err);
        manager.update(toastId, {
          type: "error",
          title: errorSpec.title,
          description: errorSpec.description,
          timeout: TOAST_TIMEOUTS.error,
        });

        throw err;
      }
    };

    return controller;
  }, [manager, activeDedupeMap]);

  return { toast };
}
