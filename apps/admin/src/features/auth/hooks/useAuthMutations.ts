import { useToast } from "@zay/ui";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ROUTES } from "@/shared/constants/routes";
import { getErrorMessage } from "@/shared/lib/format";
import { sanitizeRedirectPath } from "@/shared/lib/redirect";
import { authApi } from "../api/auth-api";
import { useAuth } from "../context/AuthProvider";
import type {
  ForgotPasswordFormValues,
  ResetPasswordFormValues,
  SignUpFormValues,
} from "../schemas/auth-schema";

/** Sign-in (or first Super Admin setup) submit handler with toasts + redirect. */
export function useLoginSubmit(isInitialSetup: boolean) {
  const navigate = useNavigate();
  const location = useLocation();
  const { signInEmail, setupFirstAdmin } = useAuth();
  const { toast } = useToast();

  return async function onSubmit(values: SignUpFormValues) {
    try {
      if (isInitialSetup) {
        await setupFirstAdmin(values.name, values.email, values.password);
        toast.success("Admin account created successfully.");
        navigate(ROUTES.onboarding, { replace: true });
      } else {
        await signInEmail(values.email, values.password);
        toast.success("Signed in successfully.");
        const from = sanitizeRedirectPath((location.state as { from?: unknown } | null)?.from);
        navigate(from, { replace: true });
      }
    } catch (err) {
      toast.error(isInitialSetup ? "Unable to create admin account." : "Unable to sign in.", {
        description: getErrorMessage(err, "Check your credentials and try again."),
      });
    }
  };
}

/** Request a password reset link; exposes the submitted email for the success state. */
export function useForgotPassword() {
  const { toast } = useToast();
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  const handleSubmit = async (values: ForgotPasswordFormValues) => {
    try {
      const redirectTo = `${window.location.origin}${ROUTES.resetPassword}`;
      await authApi.requestPasswordReset(values.email, redirectTo);
      setSubmittedEmail(values.email);
    } catch (err) {
      toast.error("Unable to send password reset email.", {
        description: getErrorMessage(err),
      });
    }
  };

  return { submittedEmail, onSubmit: handleSubmit };
}

/** Reset the password using the emailed token, then redirect to login. */
export function useResetPassword(token: string) {
  const navigate = useNavigate();
  const { toast } = useToast();

  return async function onSubmit(values: ResetPasswordFormValues) {
    try {
      await authApi.resetPassword(token, values.password);
      toast.success("Password updated successfully.", {
        description: "Sign in with your new password.",
      });
      navigate(ROUTES.login, { replace: true });
    } catch (err) {
      toast.error("Unable to reset password.", {
        description: getErrorMessage(err),
      });
    }
  };
}
