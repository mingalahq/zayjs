"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider, TooltipProvider } from "@zay/ui";
import { type ReactNode, useState } from "react";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { CartProvider } from "@/features/cart/hooks/useCart";
import { ZayApiError } from "@/shared/api/client";

export function StorefrontProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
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
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <TooltipProvider>
          <CartProvider>
            {children}
            <CartDrawer />
          </CartProvider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
