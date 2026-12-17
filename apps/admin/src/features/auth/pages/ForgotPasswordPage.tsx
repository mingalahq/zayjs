import { zodResolver } from "@hookform/resolvers/zod";
import { IconArrowLeft as ArrowLeft, IconCircleCheck as CheckCircle2 } from "@tabler/icons-react";
import { Button, Card, Field, Input, ZayLogo } from "@zay/ui";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { useForgotPassword } from "../hooks/useAuthMutations";
import { type ForgotPasswordFormValues, forgotPasswordSchema } from "../schemas/auth.schema";

export function ForgotPasswordPage() {
  const { submittedEmail, onSubmit } = useForgotPassword();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 sm:p-6">
      <Card className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <ZayLogo variant="admin" size={40} />
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900">Reset password</h1>
            <p className="text-xs text-slate-500">
              We&apos;ll send a reset link to your admin email
            </p>
          </div>
        </div>

        {submittedEmail ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50 p-3.5 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                If an admin account exists for{" "}
                <span className="font-semibold">{submittedEmail}</span>, a password reset link has
                been dispatched via the notification provider.
              </p>
            </div>
            <Link to="/login" className="block w-full">
              <Button variant="secondary" className="w-full">
                Back to Sign In
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <Field label="Admin Email" required error={errors.email?.message}>
              <Input
                type="email"
                {...register("email")}
                placeholder="admin@store.com"
                autoComplete="email"
              />
            </Field>
            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting ? "Sending..." : "Send Reset Link"}
            </Button>
          </form>
        )}

        <div className="border-t border-slate-100 pt-4 text-center">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>
      </Card>
    </div>
  );
}
