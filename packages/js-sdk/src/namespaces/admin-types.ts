import type { ApiKeyDTO, WebhookEndpointDTO } from "@zay/types";

export interface UploadedFileDTO {
  key: string;
  url: string;
  size: number;
  mimeType: string;
}

export interface ApiKeyWithChannelsDTO extends ApiKeyDTO {
  salesChannelIds?: string[];
}

export type PublicWebhookDTO = Omit<WebhookEndpointDTO, "secret">;

export interface KernelMetaDTO {
  framework: string;
  version: string;
  persistence: string;
  authEnabled?: boolean;
  plugins: Array<{ name: string; version: string }>;
  providers: Record<string, string[]>;
  permissions: Array<{ key: string; description: string }>;
  links: Array<{
    tableName: string;
    left?: { module: string; entity: string };
    right?: { module: string; entity: string };
  }>;
}

export interface QueueStatsDTO {
  mode: "local" | "bullmq" | "memory";
  queueName: string;
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
}

export interface DeadLetterWebhookJobDTO {
  jobId: string;
  name: string;
  data: {
    eventId: string;
    eventName: string;
    payload: unknown;
    createdAt: string;
  };
  attemptsMade: number;
  maxAttempts: number;
  failedReason: string;
  timestamp: number;
  finishedOn: number | null;
}
