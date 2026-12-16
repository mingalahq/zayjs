import { useCallback, useState } from "react";

export interface DisclosureState<T = undefined> {
  readonly isOpen: boolean;
  readonly data: T | null;
  readonly open: [T] extends [undefined] ? () => void : (data: T) => void;
  readonly close: () => void;
}

/**
 * Lightweight local state hook for drawers and modals.
 * Supports both simple boolean disclosures (`useDisclosure()`) and typed payload or
 * discriminated-union overlays (`useDisclosure<OrderOverlay>()`).
 */
export function useDisclosure<T = undefined>(): DisclosureState<T> {
  const [state, setState] = useState<{ isOpen: boolean; data: T | null }>({
    isOpen: false,
    data: null,
  });

  const open = useCallback((...args: [T?]) => {
    const nextData = (args.length > 0 ? args[0] : null) as T | null;
    setState({ isOpen: true, data: nextData });
  }, []) as [T] extends [undefined] ? () => void : (data: T) => void;

  const close = useCallback(() => {
    setState({ isOpen: false, data: null });
  }, []);

  return {
    isOpen: state.isOpen,
    data: state.data,
    open,
    close,
  };
}
