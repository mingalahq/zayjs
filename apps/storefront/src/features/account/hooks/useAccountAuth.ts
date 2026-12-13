"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { accountApi } from "../api/account.api";
import {
  type AuthFormValues,
  authSchema,
  type ForgotFormValues,
  forgotSchema,
} from "../schemas/account.schema";

export type AuthMode = "signin" | "signup" | "forgot";

export function useCustomerAuth(mode: AuthMode, options: { onSuccess?: () => void } = {}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { onSuccess } = options;

  return useMutation({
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
    onSuccess: () => {
      onSuccess?.();
      toast.success(
        mode === "signup" ? "Account created successfully." : "Signed in successfully.",
      );
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.account.session() });
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.account.ordersAll() });
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.account.customerAll() });
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.checkout.customer() });
    },
    onError: (err) =>
      toast.error(mode === "signup" ? "Unable to create account." : "Unable to sign in.", {
        description: getErrorMessage(err),
      }),
  });
}

export function useForgotPassword(options: { onSent?: (email: string) => void } = {}) {
  const { toast } = useToast();
  const { onSent } = options;

  return useMutation({
    mutationFn: async (vals: ForgotFormValues) => {
      await accountApi.requestPasswordReset({
        email: vals.email,
        redirectTo: `${window.location.origin}/account/reset-password`,
      });

      return vals.email;
    },
    onSuccess: (email) => {
      onSent?.(email);
    },
    onError: (err) =>
      toast.error("Unable to send password reset email.", {
        description: getErrorMessage(err),
      }),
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

  return useMutation({
    mutationFn: accountApi.signOut,
    onSuccess: () => {
      onSuccess?.();
      toast.info("You have been signed out.");
      void queryClient.invalidateQueries({ queryKey: storeQueryKeys.account.session() });
      void queryClient.removeQueries({ queryKey: storeQueryKeys.account.ordersAll() });
      void queryClient.removeQueries({ queryKey: storeQueryKeys.account.customerAll() });
      void queryClient.removeQueries({ queryKey: storeQueryKeys.checkout.customer() });
    },
    onError: (err) =>
      toast.error("Unable to sign out.", {
        description: getErrorMessage(err),
      }),
  });
}

export function useResetPassword() {
  const router = useRouter();
  const { toast } = useToast();

  return useMutation({
    mutationFn: (payload: { token: string; newPassword: string }) =>
      accountApi.resetPassword(payload),
    onSuccess: () => {
      toast.success("Password updated successfully.", {
        description: "You can now sign in with your new password.",
      });
      router.replace("/account");
    },
    onError: (err) =>
      toast.error("Unable to reset password.", {
        description: getErrorMessage(err),
      }),
  });
}
