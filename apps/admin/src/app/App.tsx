import { discoveredAdminExtensions } from "virtual:zay-admin-extensions";
import { QueryClientProvider } from "@tanstack/react-query";
import { PluginRegistryProvider } from "@zay/admin-sdk";
import { ToastProvider, TooltipProvider } from "@zay/ui";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "@/features/auth/context/AuthProvider";
import { ConfirmProvider } from "@/shared/components/ConfirmProvider";
import { ErrorBoundary } from "@/shared/components/ErrorBoundary";
import { queryClient } from "./query-client";
import { AdminRouter } from "./router";

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <TooltipProvider delay={250}>
          <ConfirmProvider>
            <AuthProvider>
              <PluginRegistryProvider extensions={discoveredAdminExtensions}>
                <BrowserRouter>
                  <ErrorBoundary>
                    <AdminRouter />
                  </ErrorBoundary>
                </BrowserRouter>
              </PluginRegistryProvider>
            </AuthProvider>
          </ConfirmProvider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
