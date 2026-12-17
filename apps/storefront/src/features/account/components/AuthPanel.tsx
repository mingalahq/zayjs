"use client";

import { IconCircleCheck as CheckCircle2 } from "@tabler/icons-react";
import { Button, Card, Field, Input } from "@zay/ui";
import type { AuthPanelState } from "../hooks/useAccountAuth";

function getAuthHeading(mode: AuthPanelState["mode"]): string {
  if (mode === "signin") {
    return "Sign in";
  }

  if (mode === "signup") {
    return "Create account";
  }

  return "Reset password";
}

function getAuthDescription(mode: AuthPanelState["mode"]): string {
  if (mode === "signin") {
    return "View your order history, saved addresses, and shipment tracking.";
  }

  if (mode === "signup") {
    return "Register to track orders and save shipping addresses.";
  }

  return "Enter your email to receive a password reset link.";
}

function getAuthSubmitLabel(mode: AuthPanelState["mode"], isPending: boolean): string {
  if (isPending) {
    return "Please wait...";
  }

  if (mode === "signin") {
    return "Sign in";
  }

  return "Create account";
}

export function AuthPanel({ auth }: { auth: AuthPanelState }) {
  const {
    mode,
    setMode,
    forgotSentEmail,
    setForgotSentEmail,
    authForm,
    forgotForm,
    authMutation,
    forgotMutation,
  } = auth;

  function renderForm() {
    if (mode === "forgot") {
      if (forgotSentEmail) {
        return (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50 p-3.5 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                If an account exists for <span className="font-semibold">{forgotSentEmail}</span>, a
                password reset link has been sent.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => {
                setForgotSentEmail(null);
                setMode("signin");
              }}
            >
              Back to Sign in
            </Button>
          </div>
        );
      }

      return (
        <form
          onSubmit={forgotForm.handleSubmit((vals) => forgotMutation.mutate(vals))}
          className="space-y-4"
          noValidate
        >
          <Field label="Email" required error={forgotForm.formState.errors.email?.message}>
            <Input type="email" {...forgotForm.register("email")} placeholder="you@example.com" />
          </Field>
          <Button type="submit" size="lg" className="w-full" disabled={forgotMutation.isPending}>
            {forgotMutation.isPending ? "Sending..." : "Send reset link"}
          </Button>
        </form>
      );
    }

    return (
      <form
        onSubmit={authForm.handleSubmit((vals) => authMutation.mutate(vals))}
        className="space-y-4"
        noValidate
      >
        {mode === "signup" && (
          <Field label="Name" error={authForm.formState.errors.name?.message}>
            <Input {...authForm.register("name")} placeholder="Kyaw Kyaw" />
          </Field>
        )}
        <Field label="Email" required error={authForm.formState.errors.email?.message}>
          <Input type="email" {...authForm.register("email")} placeholder="you@example.com" />
        </Field>
        <Field label="Password" required error={authForm.formState.errors.password?.message}>
          <Input
            type="password"
            {...authForm.register("password")}
            placeholder="At least 8 characters"
          />
        </Field>

        <Button type="submit" size="lg" className="w-full" disabled={authMutation.isPending}>
          {getAuthSubmitLabel(mode, authMutation.isPending)}
        </Button>
      </form>
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 py-10 sm:px-6 sm:py-16">
      <Card className="space-y-6 p-5 sm:p-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
            {getAuthHeading(mode)}
          </h1>
          <p className="text-xs text-neutral-500">{getAuthDescription(mode)}</p>
        </div>

        {renderForm()}

        <div className="space-y-2 border-t border-neutral-100 pt-4 text-center text-xs text-neutral-500">
          {mode === "signin" && (
            <div>
              <button
                type="button"
                onClick={() => {
                  setForgotSentEmail(null);
                  setMode("forgot");
                }}
                className="cursor-pointer font-medium text-neutral-700 hover:text-neutral-950 hover:underline"
              >
                Forgot your password?
              </button>
            </div>
          )}
          <div>
            {mode === "signin" ? (
              <>
                New here?{" "}
                <button
                  type="button"
                  onClick={() => setMode("signup")}
                  className="cursor-pointer font-medium text-neutral-950 hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => setMode("signin")}
                  className="cursor-pointer font-medium text-neutral-950 hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>
      </Card>
    </main>
  );
}
