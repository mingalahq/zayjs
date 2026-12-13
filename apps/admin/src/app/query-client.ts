import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ZayApiError } from "@/shared/api/client";

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorizedSession(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function handleCacheError(error: unknown): void {
  if (error instanceof ZayApiError && error.status === 401) {
    for (const listener of unauthorizedListeners) {
      listener();
    }
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: handleCacheError,
  }),
  mutationCache: new MutationCache({
    onError: handleCacheError,
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (error instanceof ZayApiError && error.status >= 400 && error.status < 500) {
          return false;
        }

        return failureCount < 1;
      },
    },
  },
});
