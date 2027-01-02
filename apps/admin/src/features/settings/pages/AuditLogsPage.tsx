import type { AuditLogDTO, AuditResourceType } from "@zay/types";
import { Button, Drawer, PageHeader } from "@zay/ui";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AuditLogDiffContent, formatAuditAction } from "@/shared/components/AuditLogSection";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useAuditLogs } from "@/shared/hooks/useAuditLogs";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";

const RESOURCE_LABELS: Record<AuditResourceType, string> = {
  price_list: "Price List",
  product: "Product",
  role: "Role",
  api_key: "API Key",
  order: "Order",
  store: "Store",
  user: "Staff User",
  invite: "Invite",
  webhook: "Webhook",
  promotion: "Promotion",
  draft_order: "Draft Order",
  inventory: "Inventory",
};

const AUDIT_FILTER_DEFINITIONS: DataTableFilterDefinition[] = [
  {
    key: "resource_type",
    label: "Resource",
    type: "select",
    options: [
      { value: "price_list", label: "Price List" },
      { value: "product", label: "Product" },
      { value: "role", label: "Role" },
      { value: "api_key", label: "API Key" },
      { value: "order", label: "Order" },
      { value: "store", label: "Store" },
      { value: "user", label: "Staff User" },
      { value: "invite", label: "Invite" },
      { value: "webhook", label: "Webhook" },
      { value: "promotion", label: "Promotion" },
      { value: "draft_order", label: "Draft Order" },
      { value: "inventory", label: "Inventory" },
    ],
  },
  {
    key: "created",
    label: "Timestamp",
    type: "date-range",
  },
];

function resourcePath(log: AuditLogDTO): string | null {
  switch (log.resourceType) {
    case "price_list":
      return `/price-lists/${log.resourceId}`;
    case "product":
      return `/products/${log.resourceId}`;
    case "order":
      return `/orders/${log.resourceId}`;
    case "role":
      return "/settings/roles";
    case "api_key":
      return "/settings/api-keys";
    case "store":
      return "/settings/store";
    case "inventory":
      return "/inventory";
    default:
      return null;
  }
}

export function AuditLogsPage() {
  const {
    search,
    debouncedSearch,
    offset,
    setSearch,
    setOffset,
    getFilter,
    setFilters,
    clearFilters,
  } = useListParams();

  const [selectedLog, setSelectedLog] = useState<AuditLogDTO | null>(null);

  const resourceTypeFilter = getFilter("resource_type");
  const createdPreset = getFilter("created_preset");
  const createdAfter = getFilter("created_after");
  const createdBefore = getFilter("created_before");

  const query = useAuditLogs({
    resourceType: (resourceTypeFilter || undefined) as AuditResourceType | undefined,
    q: debouncedSearch || undefined,
    createdAfter: createdAfter || undefined,
    createdBefore: createdBefore || undefined,
    limit: DEFAULT_PAGE_SIZE,
    offset,
  });

  const filterValues = useMemo(
    () => ({
      resource_type: resourceTypeFilter,
      created_preset: createdPreset,
      created_after: createdAfter,
      created_before: createdBefore,
    }),
    [resourceTypeFilter, createdPreset, createdAfter, createdBefore],
  );

  const columns = useMemo<DataTableColumn<AuditLogDTO>[]>(
    () => [
      {
        key: "createdAt",
        header: "Timestamp",
        nowrap: true,
        render: (log) => (
          <time dateTime={log.createdAt} className="text-xs text-slate-600">
            {formatDateTime(log.createdAt)}
          </time>
        ),
      },
      {
        key: "actor",
        header: "Actor",
        render: (log) => (
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-900">
              {log.actorEmail ?? log.actorId ?? "System"}
            </p>
            <p className="text-[11px] uppercase tracking-wide text-slate-400">{log.actorType}</p>
          </div>
        ),
      },
      {
        key: "action",
        header: "Action",
        render: (log) => (
          <span className="text-xs font-medium text-slate-700">
            {formatAuditAction(log.action)}
          </span>
        ),
      },
      {
        key: "resource",
        header: "Resource",
        render: (log) => {
          const href = resourcePath(log);
          const label = log.resourceLabel ?? log.resourceId;
          return (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500">
                  {RESOURCE_LABELS[log.resourceType]} ·
                </span>
                {href ? (
                  <Link
                    to={href}
                    className="truncate text-xs font-medium text-indigo-700 hover:text-indigo-800"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {label}
                  </Link>
                ) : (
                  <span className="truncate text-xs font-medium text-slate-800">{label}</span>
                )}
              </div>
              <p className="truncate font-mono text-[11px] text-slate-400">{log.resourceId}</p>
            </div>
          );
        },
      },
      {
        key: "changes",
        header: "Changes",
        align: "right",
        nowrap: true,
        render: (log) => {
          const count = log.diff?.changes ? Object.keys(log.diff.changes).length : 0;
          return (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedLog(log);
              }}
            >
              {count > 0 ? `${count} ${count === 1 ? "field" : "fields"}` : "Inspect"}
            </Button>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Log"
        description="Track staff changes across prices, roles, API keys, refunds, and store settings."
      />

      <DataTable
        rows={query.data?.audit_logs ?? []}
        columns={columns}
        rowKey={(log) => log.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        count={query.data?.count ?? 0}
        limit={DEFAULT_PAGE_SIZE}
        offset={offset}
        onPageChange={setOffset}
        searchValue={search}
        onSearchChange={setSearch}
        searchableName="audit entry"
        onRowClick={(log) => setSelectedLog(log)}
        filterDefinitions={AUDIT_FILTER_DEFINITIONS}
        filterValues={filterValues}
        onFilterValuesChange={setFilters}
        onClearAllFilters={() =>
          clearFilters(["resource_type", "created_preset", "created_after", "created_before"])
        }
        emptyTitle="No audit entries found"
        emptyDescription="Staff actions on prices, roles, API keys, refunds, and store settings will appear here."
      />

      <Drawer
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={selectedLog ? formatAuditAction(selectedLog.action) : "Audit Entry"}
        description={
          selectedLog
            ? `${selectedLog.actorEmail ?? selectedLog.actorId ?? "System"} · ${formatDateTime(selectedLog.createdAt)}`
            : undefined
        }
        width="max-w-xl"
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Resource Type</p>
                <p className="mt-0.5 font-medium text-slate-900">
                  {RESOURCE_LABELS[selectedLog.resourceType]}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Resource ID</p>
                <p className="mt-0.5 break-all font-mono text-slate-800">
                  {selectedLog.resourceId}
                </p>
              </div>
              {selectedLog.requestId && (
                <div className="col-span-2">
                  <p className="text-[11px] uppercase tracking-wide text-slate-400">Request ID</p>
                  <p className="mt-0.5 break-all font-mono text-slate-700">
                    {selectedLog.requestId}
                  </p>
                </div>
              )}
            </div>

            <AuditLogDiffContent log={selectedLog} />
          </div>
        )}
      </Drawer>
    </div>
  );
}
