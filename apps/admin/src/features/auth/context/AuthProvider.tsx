import { useQueryClient } from "@tanstack/react-query";
import { RbacProvider } from "@zay/admin-sdk";
import type { PermissionString } from "@zay/types";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { onUnauthorizedSession } from "@/app/query-client";
import { type AdminAuthUser, type AdminSessionDTO, authApi } from "../api/auth.api";

export interface AuthContextValue {
  user: AdminAuthUser | null;
  roles: string[];
  roleLabel: string;
  permissions: PermissionString[];
  hasAdmin: boolean;
  isLoading: boolean;
  isAuthenticated: boolean;
  refreshSession: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  setupFirstAdmin: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const EMPTY_PERMISSIONS: PermissionString[] = [];

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<AdminSessionDTO | null>(null);
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshSession = useCallback(async () => {
    setIsLoading(true);

    try {
      const [status, current] = await Promise.all([authApi.getStatus(), authApi.getAdminSession()]);
      setHasAdmin(status.hasAdmin || Boolean(current?.user));
      setSession(current);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    return onUnauthorizedSession(() => {
      setSession((current) => {
        if (!current) {
          return current;
        }

        queryClient.clear();

        return null;
      });
    });
  }, [queryClient]);

  const signInEmail = useCallback(
    async (email: string, password: string) => {
      const nextSession = await authApi.signInEmail(email, password);
      setSession(nextSession);
      setHasAdmin(true);
      void queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const setupFirstAdmin = useCallback(
    async (name: string, email: string, password: string) => {
      const nextSession = await authApi.setupFirstAdmin(name, email, password);
      setSession(nextSession);
      setHasAdmin(true);
      void queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const signOut = useCallback(async () => {
    await authApi.signOut();
    setSession(null);
    queryClient.clear();
  }, [queryClient]);

  const permissions = session?.permissions ?? EMPTY_PERMISSIONS;
  const roleLabel = session?.roleLabel ?? "Unauthenticated";

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      roles: session?.roles ?? [],
      roleLabel,
      permissions,
      hasAdmin,
      isLoading,
      isAuthenticated: Boolean(session?.user),
      refreshSession,
      signInEmail,
      setupFirstAdmin,
      signOut,
    }),
    [
      hasAdmin,
      isLoading,
      permissions,
      refreshSession,
      roleLabel,
      session,
      setupFirstAdmin,
      signInEmail,
      signOut,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      <RbacProvider permissions={permissions} roleLabel={roleLabel}>
        {children}
      </RbacProvider>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);

  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return ctx;
}
