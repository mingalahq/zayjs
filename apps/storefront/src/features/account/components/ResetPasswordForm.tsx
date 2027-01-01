"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { IconAlertCircle as AlertCircle } from "@tabler/icons-react";
import { Button, Card, Field, Input } from "@zay/ui";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { ZayBreadcrumbs } from "@/shared/components/ZayBreadcrumbs";
import { ROUTES } from "@/shared/constants/routes";
import { useResetPassword } from "../hooks/useAccountAuth";
import { type ResetPasswordFormValues, resetPasswordSchema } from "../schemas/account-schema";

export function ResetPasswordForm() {
  const searchParams = useSearchParams();

  const resetMutation = useResetPassword();

  const token = searchParams.get("token")?.trim() ?? "";
  const urlError = searchParams.get("error");

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const handleReset = (values: ResetPasswordFormValues) => {
    resetMutation.mutate({ token, newPassword: values.password });
  };

  return (
    <main className="mx-auto max-w-md px-4 py-10 sm:px-6 sm:py-16">
      <ZayBreadcrumbs
        className="mb-6"
        items={[
          { label: "Shop", href: ROUTES.catalog },
          { label: "Account", href: ROUTES.account },
          { label: "Reset password" },
        ]}
      />
      <Card className="space-y-6 p-5 sm:p-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
            Set new password
          </h1>
          <p className="text-xs text-neutral-500">
            Enter a new password for your customer account.
          </p>
        </div>

        {!token || urlError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl bg-rose-50 p-3.5 text-xs text-rose-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              {urlError === "INVALID_TOKEN"
                ? "This password reset link is invalid or has expired."
                : "Missing reset token. Request a new password reset link."}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit(handleReset)} className="space-y-4" noValidate>
            <Field label="New Password" required error={errors.password?.message}>
              <Input
                type="password"
                {...register("password")}
                placeholder="At least 8 characters"
              />
            </Field>
            <Field label="Confirm Password" required error={errors.confirmPassword?.message}>
              <Input
                type="password"
                {...register("confirmPassword")}
                placeholder="Re-enter new password"
              />
            </Field>
            <Button type="submit" size="lg" className="w-full" disabled={resetMutation.isPending}>
              {resetMutation.isPending ? "Updating..." : "Update password"}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
