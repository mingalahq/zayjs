import type { PlatformRepository } from "@zay/db/internal";
import {
  type ApiKeyDTO,
  type CreateApiKeyInput,
  createApiKeySchema,
  type StoreSettingsDTO,
  type UpdateStoreInput,
  updateStoreSchema,
} from "@zay/types";

export class PlatformService {
  constructor(private readonly repo: PlatformRepository) {}

  getStore(): Promise<StoreSettingsDTO> {
    return this.repo.getStore();
  }

  updateStore(rawInput: UpdateStoreInput): Promise<StoreSettingsDTO> {
    const parsed = updateStoreSchema.parse(rawInput);
    return this.repo.updateStore(parsed);
  }

  listApiKeys(): Promise<ApiKeyDTO[]> {
    return this.repo.listApiKeys();
  }

  findApiKeyByToken(token: string): Promise<ApiKeyDTO | null> {
    return this.repo.findApiKeyByToken(token);
  }

  createApiKey(rawInput: CreateApiKeyInput, createdBy?: string | null): Promise<ApiKeyDTO> {
    const parsed = createApiKeySchema.parse(rawInput);
    return this.repo.createApiKey(parsed, createdBy);
  }

  revokeApiKey(id: string): Promise<ApiKeyDTO | null> {
    return this.repo.revokeApiKey(id);
  }
}
