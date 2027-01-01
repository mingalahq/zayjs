import { useToast } from "@zay/ui";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ROUTES } from "@/shared/constants/routes";
import { getErrorMessage } from "@/shared/lib/format";
import { authApi, type InvitePreviewDTO } from "../api/auth-api";
import { useAuth } from "../context/AuthProvider";
import type { AcceptInviteFormValues } from "../schemas/auth-schema";

/** Loads the invite preview (email + role) for a given invite token. */
export function useInvitePreview(token: string) {
  const [invite, setInvite] = useState<InvitePreviewDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(
    token ? null : "Missing invite token in URL.",
  );
  const [loading, setLoading] = useState<boolean>(Boolean(token));

  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;
    setLoading(true);
    setLoadError(null);
    authApi
      .getInvitePreview(token)
      .then((data) => {
        if (active) {
          setInvite(data);
        }
      })
      .catch((err) => {
        if (active) {
          setLoadError(getErrorMessage(err, "Invite link is invalid or expired."));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  return { invite, loadError, loading };
}

/** Accepts the invite, refreshes the session and redirects to the dashboard. */
export function useAcceptInvite(token: string) {
  const navigate = useNavigate();
  const { refreshSession } = useAuth();
  const { toast } = useToast();

  return async function onSubmit(values: AcceptInviteFormValues) {
    try {
      await authApi.acceptInvite(token, values.name, values.password);
      await refreshSession();
      toast.success("Invitation accepted successfully.");
      navigate(ROUTES.home, { replace: true });
    } catch (err) {
      toast.error("Unable to accept invitation.", {
        description: getErrorMessage(err),
      });
    }
  };
}
