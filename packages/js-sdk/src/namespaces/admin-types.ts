import type {
  ApiKeyDTO,
  DeadLetterJobDTO,
  QueueStatsDTO,
  StorageUploadResult,
  WebhookEndpointDTO,
} from "@zay/types";

export type UploadedFileDTO = StorageUploadResult;
export type { QueueStatsDTO };
export type DeadLetterWebhookJobDTO = DeadLetterJobDTO;

export interface ApiKeyWithChannelsDTO extends ApiKeyDTO {
  salesChannelIds?: string[];
}

export type PublicWebhookDTO = Omit<WebhookEndpointDTO, "secret">;

export interface KernelMetaDTO {
  framework: string;
  version: string;
  persistence: string;
  authEnabled?: boolean;
  distributed?: boolean;
  plugins: Array<{ name: string; version: string }>;
  customModules?: Array<{ name: string; version: string; routePrefix?: string }>;
  providers: Record<string, string[]>;
  permissions: Array<{ key: string; description: string }>;
  roles?: Array<{ id: string; name: string; permissions: string[] }>;
  cronJobs?: Array<{ name: string; schedule: string }>;
  adminExtensions?: Array<{ id: string; kind: string }>;
  links: Array<{
    tableName: string;
    left?: { module: string; entity: string };
    right?: { module: string; entity: string };
  }>;
}
