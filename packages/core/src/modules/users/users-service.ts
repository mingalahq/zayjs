import type { UserInviteRepository } from "@zay/db/internal";
import {
  type AcceptInviteInput,
  acceptInviteSchema,
  type CreateInviteInput,
  createInviteSchema,
  type StaffInviteDTO,
  type StaffUserDTO,
  type UpdateUserRolesInput,
  updateUserRolesSchema,
} from "@zay/types";
import { BadRequestError, ConflictError } from "#http/utils";

export class UserInviteService {
  constructor(private readonly repo: UserInviteRepository) {}

  listUsers(): Promise<StaffUserDTO[]> {
    return this.repo.listStaffUsers();
  }

  retrieveUser(id: string): Promise<StaffUserDTO | null> {
    return this.repo.findStaffUserById(id);
  }

  updateUserRoles(userId: string, rawInput: UpdateUserRolesInput): Promise<StaffUserDTO | null> {
    const parsed = updateUserRolesSchema.parse(rawInput);
    return this.repo.updateUserRoles(userId, parsed.roleIds);
  }

  deleteUser(userId: string): Promise<boolean> {
    return this.repo.deleteStaffUser(userId);
  }

  listInvites(): Promise<StaffInviteDTO[]> {
    return this.repo.listInvites();
  }

  createInvite(rawInput: CreateInviteInput, invitedBy?: string | null): Promise<StaffInviteDTO> {
    const parsed = createInviteSchema.parse(rawInput);
    return this.repo.createInvite(parsed, invitedBy);
  }

  deleteInvite(id: string): Promise<boolean> {
    return this.repo.deleteInvite(id);
  }

  findInviteByToken(token: string): Promise<StaffInviteDTO | null> {
    return this.repo.findInviteByToken(token);
  }

  markInviteAccepted(id: string): Promise<StaffInviteDTO | null> {
    return this.repo.markInviteAccepted(id);
  }

  async acceptInvite(
    rawInput: AcceptInviteInput,
  ): Promise<{ user: StaffUserDTO; invite: StaffInviteDTO }> {
    const parsed = acceptInviteSchema.parse(rawInput);
    const invite = await this.repo.findInviteByToken(parsed.token);

    if (!invite) {
      throw new BadRequestError("Invalid invite token.");
    }

    if (invite.acceptedAt) {
      throw new ConflictError("Invite has already been accepted.");
    }

    if (new Date(invite.expiresAt).getTime() < Date.now()) {
      throw new BadRequestError("Invite token has expired.");
    }

    const accepted = await this.repo.markInviteAccepted(invite.id);

    if (!accepted) {
      throw new ConflictError("Invite has already been accepted or expired.");
    }

    const user = await this.repo.createStaffUser({
      name: parsed.name,
      email: invite.email,
      roleIds: [invite.roleId],
    });

    return { user, invite: accepted };
  }
}
