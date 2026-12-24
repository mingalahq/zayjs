import type { ReactNode } from "react";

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
  /** Default for every toast except loading ones. Unset uses the per-type `TOAST_TIMEOUTS`. */
  timeout?: number;
}
