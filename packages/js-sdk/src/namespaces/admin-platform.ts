import type {
  AuditLogDTO,
  AuditResourceType,
  CreateApiKeyInput,
  CreateInviteInput,
  CreateWebhookInput,
  OutboxEventDTO,
  OutboxStatus,
  RoleDefinition,
  StaffInviteDTO,
  StaffUserDTO,
  UpdateUserRolesInput,
  WebhookEndpointDTO,
  WorkflowExecutionDTO,
} from "@zay/types";
import type { ZayHttpClient } from "../client.js";
import type { ZayRequestOptions } from "../types.js";
import type {
  ApiKeyWithChannelsDTO,
  DeadLetterWebhookJobDTO,
  KernelMetaDTO,
  PublicWebhookDTO,
  QueueStatsDTO,
} from "./admin-types.js";

type AdminListQuery = {
  q?: string;
  sort?: string;
  direction?: "asc" | "desc";
};

function getListQuery(
  paramsOrOptions: AdminListQuery | ZayRequestOptions,
  options?: ZayRequestOptions,
): { params: AdminListQuery; options?: ZayRequestOptions } {
  const isRequestOptions = (
    value: AdminListQuery | ZayRequestOptions,
  ): value is ZayRequestOptions =>
    "headers" in value ||
    "query" in value ||
    "signal" in value ||
    "timeoutMs" in value ||
    "cache" in value ||
    "idempotencyKey" in value;

  if (isRequestOptions(paramsOrOptions)) {
    return { params: {}, options: paramsOrOptions };
  }

  return { params: paramsOrOptions, options };
}

export function createAdminPlatformNamespace(client: ZayHttpClient) {
  return {
    users: {
      list(paramsOrOptions: AdminListQuery | ZayRequestOptions = {}, options?: ZayRequestOptions) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ users: StaffUserDTO[]; count: number }>("/admin/users", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },

      updateRoles(userId: string, payload: UpdateUserRolesInput, options?: ZayRequestOptions) {
        return client.patch<{ user: StaffUserDTO }>(
          `/admin/users/${encodeURIComponent(userId)}/roles`,
          payload,
          options,
        );
      },

      delete(userId: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/users/${encodeURIComponent(userId)}`,
          options,
        );
      },
    },

    rbac: {
      listRoles(
        paramsOrOptions: AdminListQuery | ZayRequestOptions = {},
        options?: ZayRequestOptions,
      ) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ roles: RoleDefinition[]; count: number }>("/admin/rbac/roles", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },

      listPermissions(options?: ZayRequestOptions) {
        return client.get<{ permissions: Array<{ key: string; description: string }> }>(
          "/admin/rbac/permissions",
          options,
        );
      },

      createRole(
        payload: { name: string; description: string; permissions: string[] },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ role: RoleDefinition }>("/admin/rbac/roles", payload, options);
      },

      updateRole(
        id: string,
        payload: { name: string; description: string; permissions: string[] },
        options?: ZayRequestOptions,
      ) {
        return client.patch<{ role: RoleDefinition }>(
          `/admin/rbac/roles/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      deleteRole(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/rbac/roles/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    invites: {
      list(paramsOrOptions: AdminListQuery | ZayRequestOptions = {}, options?: ZayRequestOptions) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ invites: StaffInviteDTO[]; count: number }>("/admin/invites", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },

      create(payload: CreateInviteInput, options?: ZayRequestOptions) {
        return client.post<{ invite: StaffInviteDTO }>("/admin/invites", payload, options);
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/invites/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    apiKeys: {
      list(paramsOrOptions: AdminListQuery | ZayRequestOptions = {}, options?: ZayRequestOptions) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ api_keys: ApiKeyWithChannelsDTO[]; count: number }>("/admin/api-keys", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },

      create(payload: CreateApiKeyInput, options?: ZayRequestOptions) {
        return client.post<{ api_key: ApiKeyWithChannelsDTO }>("/admin/api-keys", payload, options);
      },

      revoke(id: string, options?: ZayRequestOptions) {
        return client.post<{ api_key: ApiKeyWithChannelsDTO }>(
          `/admin/api-keys/${encodeURIComponent(id)}/revoke`,
          undefined,
          options,
        );
      },

      updateSalesChannels(
        id: string,
        payload: { add: string[]; remove: string[] },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ api_key: ApiKeyWithChannelsDTO }>(
          `/admin/api-keys/${encodeURIComponent(id)}/sales-channels`,
          payload,
          options,
        );
      },
    },

    webhooks: {
      list(paramsOrOptions: AdminListQuery | ZayRequestOptions = {}, options?: ZayRequestOptions) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<{ webhooks: PublicWebhookDTO[]; count: number }>("/admin/webhooks", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },

      create(payload: CreateWebhookInput, options?: ZayRequestOptions) {
        return client.post<{ webhook: WebhookEndpointDTO }>("/admin/webhooks", payload, options);
      },

      update(
        id: string,
        payload: {
          url?: string;
          events?: string[];
          description?: string | null;
          isActive?: boolean;
        },
        options?: ZayRequestOptions,
      ) {
        return client.patch<{ webhook: PublicWebhookDTO }>(
          `/admin/webhooks/${encodeURIComponent(id)}`,
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/webhooks/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    outbox: {
      list(
        params: {
          limit?: number;
          offset?: number;
          status?: OutboxStatus;
          q?: string;
          sort?: string;
          direction?: "asc" | "desc";
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{
          events: OutboxEventDTO[];
          count: number;
          limit: number;
          offset: number;
        }>("/admin/outbox", {
          ...options,
          query: {
            limit: params.limit,
            offset: params.offset,
            status: params.status,
            q: params.q,
            sort: params.sort,
            direction: params.direction,
            ...options?.query,
          },
        });
      },

      flush(options?: ZayRequestOptions) {
        return client.post<{
          flushed: boolean;
          processed: number;
          delivered: number;
          failed: number;
        }>("/admin/outbox/flush", undefined, options);
      },
    },

    queues: {
      stats(options?: ZayRequestOptions) {
        return client.get<{
          queues: { webhooks: QueueStatsDTO; cron: QueueStatsDTO };
        }>("/admin/queues/stats", options);
      },

      listFailedWebhooks(params: { limit?: number } = {}, options?: ZayRequestOptions) {
        return client.get<{
          mode: "bullmq" | "memory";
          jobs: DeadLetterWebhookJobDTO[];
          count: number;
        }>("/admin/queues/webhooks/failed", {
          ...options,
          query: { limit: params.limit, ...options?.query },
        });
      },

      retryFailedWebhook(jobId: string, options?: ZayRequestOptions) {
        return client.post<{ jobId: string; retried: boolean }>(
          `/admin/queues/webhooks/failed/${encodeURIComponent(jobId)}/retry`,
          undefined,
          options,
        );
      },

      removeFailedWebhook(jobId: string, options?: ZayRequestOptions) {
        return client.delete<{ jobId: string; removed: boolean }>(
          `/admin/queues/webhooks/failed/${encodeURIComponent(jobId)}`,
          options,
        );
      },
    },

    workflows: {
      listExecutions(
        params: {
          limit?: number;
          offset?: number;
          q?: string;
          status?: string;
          created_after?: string;
          created_before?: string;
          sort?: string;
          direction?: "asc" | "desc";
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{
          executions: WorkflowExecutionDTO[];
          count: number;
          limit?: number;
          offset?: number;
        }>("/admin/workflows/executions", {
          ...options,
          query: {
            limit: params.limit,
            offset: params.offset,
            q: params.q,
            status: params.status,
            created_after: params.created_after,
            created_before: params.created_before,
            sort: params.sort,
            direction: params.direction,
            ...options?.query,
          },
        });
      },

      retrieveExecution(id: string, options?: ZayRequestOptions) {
        return client.get<{ execution: WorkflowExecutionDTO }>(
          `/admin/workflows/executions/${encodeURIComponent(id)}`,
          options,
        );
      },

      compensateExecution(id: string, options?: ZayRequestOptions) {
        return client.post<{ execution: WorkflowExecutionDTO }>(
          `/admin/workflows/executions/${encodeURIComponent(id)}/compensate`,
          undefined,
          options,
        );
      },
    },

    kernel: {
      meta(paramsOrOptions: AdminListQuery | ZayRequestOptions = {}, options?: ZayRequestOptions) {
        const { params, options: requestOptions } = getListQuery(paramsOrOptions, options);

        return client.get<KernelMetaDTO>("/admin/kernel/meta", {
          ...requestOptions,
          query: { ...params, ...requestOptions?.query },
        });
      },
    },

    auditLogs: {
      list(
        params: {
          resource_type?: AuditResourceType;
          resource_id?: string;
          actor_id?: string;
          action?: string;
          q?: string;
          created_after?: string;
          created_before?: string;
          limit?: number;
          offset?: number;
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{
          audit_logs: AuditLogDTO[];
          count: number;
          limit: number;
          offset: number;
        }>("/admin/audit-logs", {
          ...options,
          query: {
            resource_type: params.resource_type,
            resource_id: params.resource_id,
            actor_id: params.actor_id,
            action: params.action,
            q: params.q,
            created_after: params.created_after,
            created_before: params.created_before,
            limit: params.limit,
            offset: params.offset,
            ...options?.query,
          },
        });
      },
    },
  };
}
