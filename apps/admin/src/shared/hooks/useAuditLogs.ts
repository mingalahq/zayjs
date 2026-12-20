import { useQuery } from "@tanstack/react-query";
import type { AuditResourceType } from "@zay/types";
import { adminSdk } from "@/shared/api/client";
import { queryKeys } from "@/shared/api/query-keys";

export interface UseAuditLogsParams {
  resourceType?: AuditResourceType;
  resourceId?: string;
  actorId?: string;
  action?: string;
  q?: string;
  createdAfter?: string;
  createdBefore?: string;
  limit?: number;
  offset?: number;
  enabled?: boolean;
}

export function useAuditLogs(params: UseAuditLogsParams = {}) {
  const { enabled = true, ...queryParams } = params;
  const requestParams = {
    resource_type: queryParams.resourceType,
    resource_id: queryParams.resourceId,
    actor_id: queryParams.actorId,
    action: queryParams.action,
    q: queryParams.q,
    created_after: queryParams.createdAfter,
    created_before: queryParams.createdBefore,
    limit: queryParams.limit ?? 10,
    offset: queryParams.offset ?? 0,
  };

  return useQuery({
    queryKey: queryKeys.auditLogs.list(requestParams),
    queryFn: () => adminSdk.admin.auditLogs.list(requestParams),
    enabled,
  });
}
