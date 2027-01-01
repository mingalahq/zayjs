"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { ROUTES } from "@/shared/constants/routes";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { accountApi } from "../api/account-api";
import {
  type AuthFormValues,
  authSchema,
  type ForgotFormValues,
  forgotSchema,
} from "../schemas/account-schema";

export type AuthMode = "signin" | "signup" | "forgot";

export function useCustomerAuth(mode: AuthMode, options: { onSuccess?: () => void } = {}) {
  const { onSuccess } = options;

  return useAppMutation({
    mutationFn: async (vals: AuthFormValues) => {
      if (mode === "signup") {
        await accountApi.signUp({
          name: vals.name?.trim() || vals.email.split("@")[0] || "Customer",
          email: vals.email,
          password: vals.password,
        });
        await accountApi.getCustomerProfile();

        return;
      }

      await accountApi.signIn({ email: vals.email, password: vals.password });
    },
    invalidateKeys: [
      storeQueryKeys.account.session(),
      storeQueryKeys.account.ordersAll(),
      storeQueryKeys.account.customerAll(),
      storeQueryKeys.checkout.customer(),
    ],
    successMessage: mode === "signup" ? "Account created successfully." : "Signed in successfully.",
    errorMessage: mode === "signup" ? "Unable to create account." : "Unable to sign in.",
    onSuccess: () => {
      onSuccess?.();
    },
  });
}

export function useForgotPassword(options: { onSent?: (email: string) => void } = {}) {
  const { onSent } = options;

  return useAppMutation({
    mutationFn: async (vals: ForgotFormValues) => {
      await accountApi.requestPasswordReset({
        email: vals.email,
        redirectTo: `${window.location.origin}${ROUTES.accountResetPassword}`,
      });

      return vals.email;
    },
    errorMessage: "Unable to send password reset email.",
    onSuccess: (email) => {
      onSent?.(email);
    },
  });
}

/**
 * Sign-in / sign-up / forgot-password panel state. Lives in the parent view so
 * mode and typed values persist across session changes (e.g. after sign out).
 */
export function useAuthPanel() {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [forgotSentEmail, setForgotSentEmail] = useState<string | null>(null);

  const authForm = useForm<AuthFormValues>({
    resolver: zodResolver(authSchema),
    defaultValues: { name: "", email: "", password: "" },
  });

  const forgotForm = useForm<ForgotFormValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: "" },
  });

  const authMutation = useCustomerAuth(mode, {
    onSuccess: () => {
      authForm.reset({ name: "", email: "", password: "" });
    },
  });
  const forgotMutation = useForgotPassword({ onSent: setForgotSentEmail });

  return {
    mode,
    setMode,
    forgotSentEmail,
    setForgotSentEmail,
    authForm,
    forgotForm,
    authMutation,
    forgotMutation,
  };
}

export type AuthPanelState = ReturnType<typeof useAuthPanel>;

export function useSignOut(options: { onSuccess?: () => void } = {}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { onSuccess } = options;

  return useAppMutation({
    mutationFn: accountApi.signOut,
    invalidateKeys: [storeQueryKeys.account.session()],
    errorMessage: "Unable to sign out.",
    onSuccess: () => {
      onSuccess?.();
      toast.info("You have been signed out.");
      void queryClient.removeQueries({ queryKey: storeQueryKeys.account.ordersAll() });
      void queryClient.removeQueries({ queryKey: storeQueryKeys.account.customerAll() });
      void queryClient.removeQueries({ queryKey: storeQueryKeys.checkout.customer() });
    },
  });
}

export function useResetPassword() {
  const router = useRouter();
  const { toast } = useToast();

  return useAppMutation({
    mutationFn: (payload: { token: string; newPassword: string }) =>
      accountApi.resetPassword(payload),
    errorMessage: "Unable to reset password.",
    onSuccess: () => {
      toast.success("Password updated successfully.", {
        description: "You can now sign in with your new password.",
      });
      router.replace(ROUTES.account);
    },
  });
}
