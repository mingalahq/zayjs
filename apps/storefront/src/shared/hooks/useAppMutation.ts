"use client";

import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { getErrorMessage } from "@/shared/lib/format";

export interface UseAppMutationOptions<TData, TVariables> {
  mutationFn: (variables: TVariables) => Promise<TData>;
  invalidateKeys?:
    | readonly QueryKey[]
    | ((data: TData, variables: TVariables) => readonly QueryKey[]);
  successMessage?: string | ((data: TData, variables: TVariables) => string | undefined);
  errorMessage?: string | ((error: unknown, variables: TVariables) => string);
  onSuccess?: (data: TData, variables: TVariables) => void;
  onError?: (error: unknown, variables: TVariables) => void;
}

/**
 * Standardized Storefront mutation hook with automatic toast feedback and TanStack Query cache invalidation.
 */
export function useAppMutation<TData, TVariables = void>({
  mutationFn,
  invalidateKeys,
  successMessage,
  errorMessage = "Action failed.",
  onSuccess,
  onError,
}: UseAppMutationOptions<TData, TVariables>) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn,
    onSuccess: (data, variables) => {
      const message =
        typeof successMessage === "function" ? successMessage(data, variables) : successMessage;

      if (message) {
        toast.success(message);
      }

      const keys =
        typeof invalidateKeys === "function" ? invalidateKeys(data, variables) : invalidateKeys;

      if (keys) {
        for (const queryKey of keys) {
          void queryClient.invalidateQueries({ queryKey });
        }
      }

      onSuccess?.(data, variables);
    },
    onError: (err, variables) => {
      const title =
        typeof errorMessage === "function" ? errorMessage(err, variables) : errorMessage;
      toast.error(title, { description: getErrorMessage(err) });
      onError?.(err, variables);
    },
  });
}
