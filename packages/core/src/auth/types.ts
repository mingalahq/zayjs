import type { ZayDbClient, ZayQueryExecutor } from "@zay/db";
import type { RbacRepository } from "@zay/db/internal";
import type { ZayLogger } from "#kernel/logger";
import type { UserInviteService } from "#modules/users/users-service";
import type { RbacService } from "#rbac/rbac-service";

export type AuthAudience = "admin" | "storefront";

export interface ResetPasswordCallbackPayload {
  user: {
    id: string;
    email: string;
    name?: string;
  };
  url: string;
  token: string;
}

export interface PasswordResetNotifierOptions {
  channel?: string;
  template?: string;
  subject?: string;
  logger?: ZayLogger;
}

export interface ZayAuthOptions {
  dbClient: ZayDbClient<Record<string, unknown>>;
  basePath?: string;
  cookiePrefix?: string;
  schema?: Record<string, unknown>;
  defaultRole?: string;
  baseUrl?: string;
  secret?: string;
  trustedOrigins?: readonly string[];
  allowLanOrigins?: boolean;
  onSendResetPassword?: (payload: ResetPasswordCallbackPayload) => Promise<void> | void;
}

export interface ZaySessionUser {
  id: string;
  email: string;
  name?: string;
  role?: string;
  emailVerified?: boolean;
}

export interface ZayAuthInstance {
  handler(request: Request): Promise<Response>;
  resolveUser(headers: Headers): Promise<ZaySessionUser | null>;
}

export interface AuthRouterDeps {
  adminAuth: ZayAuthInstance;
  customerAuth: ZayAuthInstance;
  usersService: UserInviteService;
  rbac: RbacService;
  rbacRepo: RbacRepository;
  dbPool?: ZayQueryExecutor;
}
