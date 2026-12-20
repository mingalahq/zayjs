import { IconHistory as History } from "@tabler/icons-react";
import type { AuditLogDTO, AuditResourceType } from "@zay/types";
import { Badge, Button, Drawer } from "@zay/ui";
import { useMemo, useState } from "react";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { useAuditLogs } from "@/shared/hooks/useAuditLogs";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatDateTime } from "@/shared/lib/format";

const ACTION_LABELS: Record<string, string> = {
  "price_list.created": "Price list created",
  "price_list.updated": "Price list updated",
  "price_list.prices_added": "Prices added",
  "price_list.deleted": "Price list deleted",
  "variant.prices_updated": "Variant prices updated",
  "role.created": "Role created",
  "role.updated": "Role updated",
  "role.deleted": "Role deleted",
  "api_key.created": "API key created",
  "api_key.revoked": "API key revoked",
  "api_key.sales_channels_updated": "API key channels updated",
  "order.refunded": "Order refunded",
  "store.updated": "Store settings updated",
};

export function formatAuditAction(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

function actionBadgeVariant(
  action: string,
): "success" | "warning" | "danger" | "neutral" | "accent" {
  if (action.endsWith(".created") || action.endsWith(".prices_added")) {
    return "success";
  }

  if (action.endsWith(".deleted") || action.endsWith(".revoked")) {
    return "danger";
  }

  if (action.endsWith(".refunded")) {
    return "warning";
  }

  return "accent";
}

export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "—";
  }

  if (typeof value === "string") {
    return value.length === 0 ? "—" : value;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return "";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stableArrayEntries(items: unknown[]): Array<{ key: string; item: unknown }> {
  const seen = new Map<string, number>();

  return items.map((item) => {
    const base =
      item && typeof item === "object" ? JSON.stringify(item) : `${typeof item}:${String(item)}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { key: `${base}#${count}`, item };
  });
}

export function AuditValueView({ value, strike = false }: { value: unknown; strike?: boolean }) {
  const textClass = strike ? "text-slate-500 line-through" : "font-medium text-slate-900";

  if (value === null || value === undefined || typeof value !== "object") {
    return <span className={`break-all ${textClass}`}>{formatAuditValue(value)}</span>;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="text-slate-400">None</span>;
    }

    const keyed = stableArrayEntries(value);
    const allPrimitive = value.every((item) => item === null || typeof item !== "object");
    if (allPrimitive) {
      return (
        <div className="flex flex-wrap gap-1.5">
          {keyed.map(({ key, item }) => (
            <span
              key={key}
              className={`inline-flex rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] ${textClass}`}
            >
              {formatAuditValue(item)}
            </span>
          ))}
        </div>
      );
    }

    return (
      <div className="space-y-2">
        {keyed.map(({ key, item }) => (
          <div key={key} className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
            <AuditValueView value={item} strike={strike} />
          </div>
        ))}
      </div>
    );
  }

  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      return <span className="text-slate-400">None</span>;
    }

    return (
      <dl className="space-y-1">
        {entries.map(([key, nestedVal]) => (
          <div key={key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <dt className="font-mono text-slate-600">{key}:</dt>
            <dd className="min-w-0 flex-1">
              <AuditValueView value={nestedVal} strike={strike} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  return <span className={`break-all ${textClass}`}>{String(value)}</span>;
}

export function AuditLogDiffContent({ log }: { log: AuditLogDTO }) {
  const changes = log.diff?.changes ? Object.entries(log.diff.changes) : [];
  const metadata = log.diff?.metadata ? Object.entries(log.diff.metadata) : [];

  return (
    <div className="space-y-4 text-xs">
      {changes.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-800">Field Changes</h3>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {changes.map(([field, change]) => {
              const isComplex =
                (change.from !== null && typeof change.from === "object") ||
                (change.to !== null && typeof change.to === "object");

              return (
                <div key={field} className="space-y-1.5 p-3">
                  <p className="font-mono font-semibold text-slate-700">{field}</p>
                  {isComplex ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1 rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          Before
                        </p>
                        <AuditValueView value={change.from} strike />
                      </div>
                      <div className="space-y-1 rounded-lg border border-slate-200/80 bg-white p-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          After
                        </p>
                        <AuditValueView value={change.to} />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-baseline gap-2">
                      <AuditValueView value={change.from} strike />
                      <span className="text-slate-400">→</span>
                      <AuditValueView value={change.to} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {metadata.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-800">Metadata</h3>
          <dl className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            {metadata.map(([key, value]) => {
              const isComplex = value !== null && typeof value === "object";
              return (
                <div
                  key={key}
                  className={
                    isComplex
                      ? "space-y-1 pt-1 first:pt-0"
                      : "flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                  }
                >
                  <dt className="font-mono text-slate-600">{key}:</dt>
                  <dd className="min-w-0 flex-1">
                    <AuditValueView value={value} />
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      )}
    </div>
  );
}

export interface AuditLogSectionProps {
  resourceType: AuditResourceType;
  resourceId?: string;
  title?: string;
  emptyMessage?: string;
  pageSize?: number;
  enabled?: boolean;
}

export function AuditLogSection({
  resourceType,
  resourceId,
  title = "Change History",
  emptyMessage = "No changes recorded yet.",
  pageSize = 10,
  enabled = true,
}: AuditLogSectionProps) {
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [selectedLog, setSelectedLog] = useState<AuditLogDTO | null>(null);

  const query = useAuditLogs({
    resourceType,
    resourceId,
    q: debouncedSearch.trim() || undefined,
    limit: pageSize,
    offset,
    enabled,
  });

  const logs = query.data?.audit_logs ?? [];
  const totalCount = query.data?.count ?? 0;

  const columns = useMemo<DataTableColumn<AuditLogDTO>[]>(
    () => [
      {
        key: "action",
        header: "Action",
        render: (log) => (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={actionBadgeVariant(log.action)}>{formatAuditAction(log.action)}</Badge>
            {!resourceId && log.resourceLabel && (
              <span className="text-xs font-medium text-slate-800">{log.resourceLabel}</span>
            )}
          </div>
        ),
      },
      {
        key: "actor",
        header: "Actor",
        maxWidth: 220,
        text: (log) => log.actorEmail ?? log.actorId ?? "System",
        render: (log) => (
          <span className="text-xs text-slate-700">
            {log.actorEmail ?? log.actorId ?? "System"}
          </span>
        ),
      },
      {
        key: "createdAt",
        header: "Timestamp",
        nowrap: true,
        render: (log) => (
          <time dateTime={log.createdAt} className="text-xs text-slate-500">
            {formatDateTime(log.createdAt)}
          </time>
        ),
      },
      {
        key: "diff",
        header: "Changes",
        align: "right",
        nowrap: true,
        render: (log) => {
          const changeCount = log.diff?.changes ? Object.keys(log.diff.changes).length : 0;
          const hasMetadata = Boolean(
            log.diff?.metadata && Object.keys(log.diff.metadata).length > 0,
          );

          if (changeCount === 0 && !hasMetadata) {
            return <span className="text-xs text-slate-400">—</span>;
          }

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
              {changeCount > 0 ? `View diff (${changeCount})` : "View details"}
            </Button>
          );
        },
      },
    ],
    [resourceId],
  );

  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        </div>
        <span className="text-xs text-slate-400">
          {totalCount} {totalCount === 1 ? "entry" : "entries"}
        </span>
      </div>

      <DataTable
        rows={logs}
        columns={columns}
        rowKey={(log) => log.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        count={totalCount}
        limit={pageSize}
        offset={offset}
        onPageChange={setOffset}
        searchValue={search}
        onSearchChange={(next) => {
          setSearch(next);
          setOffset(0);
        }}
        searchableName="change"
        onRowClick={(log) => {
          const hasChanges = Boolean(log.diff?.changes && Object.keys(log.diff.changes).length > 0);
          const hasMetadata = Boolean(
            log.diff?.metadata && Object.keys(log.diff.metadata).length > 0,
          );
          if (hasChanges || hasMetadata) {
            setSelectedLog(log);
          }
        }}
        emptyTitle="No change history"
        emptyDescription={emptyMessage}
      />

      <Drawer
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={selectedLog ? formatAuditAction(selectedLog.action) : title}
        description={
          selectedLog
            ? `${selectedLog.actorEmail ?? selectedLog.actorId ?? "System"} · ${formatDateTime(selectedLog.createdAt)}`
            : undefined
        }
        width="max-w-xl"
      >
        {selectedLog && <AuditLogDiffContent log={selectedLog} />}
      </Drawer>
    </section>
  );
}
