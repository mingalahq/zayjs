import type {
  ApiKeyWithChannelsDTO,
  DeadLetterJobDTO,
  KernelMetaDTO,
  PublicWebhookDTO,
  QueueStatsDTO,
  StorageUploadResult,
} from "@zay/types";

export type UploadedFileDTO = StorageUploadResult;
export type DeadLetterWebhookJobDTO = DeadLetterJobDTO;
export type { ApiKeyWithChannelsDTO, KernelMetaDTO, PublicWebhookDTO, QueueStatsDTO };
