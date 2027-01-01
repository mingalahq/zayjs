import { zodResolver } from "@hookform/resolvers/zod";
import { IconAlertCircle as AlertCircle } from "@tabler/icons-react";
import { Button, Card, Field, Input, ZayLogo } from "@zay/ui";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router-dom";
import { ROUTES } from "@/shared/constants/routes";
import { useResetPassword } from "../hooks/useAuthMutations";
import { type ResetPasswordFormValues, resetPasswordSchema } from "../schemas/auth-schema";

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();

  const token = searchParams.get("token")?.trim() ?? "";
  const urlError = searchParams.get("error");
  const onSubmit = useResetPassword(token);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 sm:p-6">
      <Card className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <ZayLogo variant="admin" size={40} />
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900">Set new password</h1>
            <p className="text-xs text-slate-500">Choose a strong password for your account</p>
          </div>
        </div>

        {!token || urlError ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-rose-50 p-3.5 text-xs text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                {urlError === "INVALID_TOKEN"
                  ? "This password reset link is invalid or has expired."
                  : "Missing reset token. Please request a new password reset link."}
              </p>
            </div>
            <Button
              render={<Link to={ROUTES.forgotPassword} />}
              nativeButton={false}
              variant="secondary"
              className="w-full"
            >
              Request new link
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <Field label="New Password" required error={errors.password?.message}>
              <Input
                type="password"
                {...register("password")}
                placeholder="Minimum 8 characters"
                autoComplete="new-password"
              />
            </Field>
            <Field label="Confirm Password" required error={errors.confirmPassword?.message}>
              <Input
                type="password"
                {...register("confirmPassword")}
                placeholder="Re-enter new password"
                autoComplete="new-password"
              />
            </Field>
            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting ? "Updating..." : "Update Password"}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
