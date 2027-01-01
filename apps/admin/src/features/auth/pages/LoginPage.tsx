import { zodResolver } from "@hookform/resolvers/zod";
import { IconSparkles as Sparkles } from "@tabler/icons-react";
import { Button, Card, Field, Input, ZayLogo } from "@zay/ui";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router-dom";
import { APP_NAME } from "@/shared/constants/brand";
import { ROUTES } from "@/shared/constants/routes";
import { useAuth } from "../context/AuthProvider";
import { useLoginSubmit } from "../hooks/useAuthMutations";
import { type SignUpFormValues, signInSchema, signUpSchema } from "../schemas/auth-schema";

export function LoginPage() {
  const { hasAdmin } = useAuth();
  const [searchParams] = useSearchParams();

  const isInitialSetup = !hasAdmin;
  const isDemoLogin = searchParams.get("demo") === "1";
  const onSubmit = useLoginSubmit(isInitialSetup);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpFormValues>({
    resolver: zodResolver(isInitialSetup ? signUpSchema : signInSchema),
    defaultValues: {
      name: "",
      email: isDemoLogin && !isInitialSetup ? "admin@store.com" : "",
      password: isDemoLogin && !isInitialSetup ? "12345678" : "",
    },
  });

  const idleLabel = isInitialSetup ? "Create Super Admin & Continue" : "Sign In";
  const submittingLabel = isInitialSetup ? "Creating account..." : "Signing in...";
  const submitLabel = isSubmitting ? submittingLabel : idleLabel;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 sm:p-6">
      <Card className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <ZayLogo variant="admin" size={40} />
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900">{APP_NAME}</h1>
            <p className="text-xs text-slate-500">
              {isInitialSetup
                ? "Create your Super Admin account to get started"
                : "Sign in to manage your store"}
            </p>
          </div>
        </div>

        {isInitialSetup && (
          <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <p>
              First-time setup: this account will be assigned the{" "}
              <span className="font-semibold text-slate-900">Super Admin</span> role, followed by
              store onboarding.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {isInitialSetup && (
            <Field label="Full Name" required error={errors.name?.message}>
              <Input {...register("name")} placeholder="Kyaw Kyaw" autoComplete="name" />
            </Field>
          )}
          <Field label="Email" required error={errors.email?.message}>
            <Input
              type="email"
              {...register("email")}
              placeholder="admin@store.com"
              autoComplete="email"
            />
          </Field>
          <Field label="Password" required error={errors.password?.message}>
            <Input
              type="password"
              {...register("password")}
              placeholder="Minimum 8 characters"
              autoComplete={isInitialSetup ? "new-password" : "current-password"}
            />
          </Field>
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {submitLabel}
          </Button>
        </form>

        {!isInitialSetup && (
          <div className="space-y-2 border-t border-slate-100 pt-4 text-center text-xs">
            <Link
              to={ROUTES.forgotPassword}
              className="font-medium text-indigo-600 hover:underline"
            >
              Forgot your password?
            </Link>
            <p className="text-slate-400">
              Need access? Ask an admin to invite you in Settings → Users.
            </p>
          </div>
        )}
      </Card>
    </main>
  );
}
