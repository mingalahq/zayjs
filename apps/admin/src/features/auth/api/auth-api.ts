import type {
  AdminAuthStatusDTO,
  AdminAuthUser,
  AdminSessionDTO,
  InvitePreviewDTO,
} from "@zay/js-sdk";
import { adminSdk, ZayApiError } from "@/shared/api/client";

export type { AdminAuthStatusDTO, AdminAuthUser, AdminSessionDTO, InvitePreviewDTO };

export const authApi = {
  async getStatus(): Promise<AdminAuthStatusDTO> {
    try {
      return await adminSdk.auth.admin.status();
    } catch {
      return { hasAdmin: true, authEnabled: true };
    }
  },

  async getAdminSession(): Promise<AdminSessionDTO | null> {
    try {
      return await adminSdk.auth.admin.me();
    } catch {
      return null;
    }
  },

  async setupFirstAdmin(name: string, email: string, password: string): Promise<AdminSessionDTO> {
    const body = await adminSdk.auth.admin.setup({ name, email, password });

    if (!body?.user) {
      throw new ZayApiError({
        status: 500,
        code: "SETUP_FAILED",
        message: "Could not create initial admin account",
      });
    }

    return body;
  },

  async signInEmail(email: string, password: string): Promise<AdminSessionDTO> {
    try {
      const me = await adminSdk.auth.admin.signIn({ email, password });

      if (!me?.user) {
        throw new ZayApiError({
          status: 403,
          code: "FORBIDDEN",
          message: "This account does not have admin access",
        });
      }

      return me;
    } catch (err) {
      if (err instanceof ZayApiError && err.status === 403) {
        await adminSdk.auth.admin.signOut().catch((signOutErr) => {
          console.warn("[Auth] Failed to clear non-admin session", { error: signOutErr });
        });
      }

      throw err;
    }
  },

  async getInvitePreview(token: string): Promise<InvitePreviewDTO> {
    const body = await adminSdk.auth.admin.getInvite(token);

    if (!body?.invite) {
      throw new ZayApiError({
        status: 404,
        code: "INVITE_INVALID",
        message: "Invite link is invalid or expired",
      });
    }

    return body.invite;
  },

  async acceptInvite(token: string, name: string, password: string): Promise<AdminSessionDTO> {
    const body = await adminSdk.auth.admin.acceptInvite({ token, name, password });

    if (!body?.user) {
      throw new ZayApiError({
        status: 400,
        code: "INVITE_ACCEPT_FAILED",
        message: "Could not accept invite",
      });
    }

    return body;
  },

  async requestPasswordReset(email: string, redirectTo: string): Promise<void> {
    await adminSdk.auth.admin.requestPasswordReset({ email, redirectTo });
  },

  async resetPassword(token: string, newPassword: string): Promise<void> {
    await adminSdk.auth.admin.resetPassword({ token, newPassword });
  },

  async signOut(): Promise<void> {
    await adminSdk.auth.admin.signOut().catch((err) => {
      console.warn("[Auth] Failed to sign out admin session", { error: err });
    });
  },
};
