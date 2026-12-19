import { IconActivity as Activity, IconRefresh as RefreshCw } from "@tabler/icons-react";
import type { WorkflowExecutionDTO } from "@zay/types";
import { Badge, Button, Card, Drawer, PageHeader, StatusBadge } from "@zay/ui";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilterBar";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";
import { useWorkflowExecutions } from "../hooks/useSettings";

function getWorkflowStatusVariant(status: string): "success" | "warning" | "danger" {
  if (status === "completed") {
    return "success";
  }

  if (status === "compensated") {
    return "warning";
  }

  return "danger";
}

const FILTER_DEFINITIONS: readonly DataTableFilterDefinition[] = [
  {
    key: "status",
    label: "Status",
    type: "select",
    options: [
      { value: "completed", label: "Completed" },
      { value: "compensated", label: "Compensated" },
      { value: "failed", label: "Failed" },
      { value: "running", label: "Running" },
    ],
    searchable: false,
  },
  { key: "created", label: "Started", type: "date-range" },
];

const WORKFLOW_FILTER_KEYS = [
  "status",
  "created_preset",
  "created_after",
  "created_before",
] as const;

export function WorkflowExecutionsPage() {
  const detailDrawer = useDisclosure<WorkflowExecutionDTO>();
  const selected = detailDrawer.data;
  const list = useListParams();
  const statusFilter = list.getFilter("status");
  const createdPreset = list.getFilter("created_preset");
  const createdAfter = list.getFilter("created_after");
  const createdBefore = list.getFilter("created_before");

  const filterValues = {
    status: statusFilter,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
  };

  const query = useWorkflowExecutions({
    limit: DEFAULT_PAGE_SIZE,
    offset: list.offset,
    q: list.debouncedSearch || undefined,
    status: statusFilter || undefined,
    createdAfter: createdAfter || undefined,
    createdBefore: createdBefore || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });

  const columns: DataTableColumn<WorkflowExecutionDTO>[] = [
    {
      key: "workflowName",
      header: "Workflow",
      sortable: true,
      maxWidth: 220,
      text: (w) => `${w.workflowName} - ${w.id}`,
      render: (w) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Activity className="h-4 w-4" />
          </div>
          <div>
            <p className="font-medium text-slate-900">{w.workflowName}</p>
            <p className="font-mono text-xs text-slate-400">{w.id}</p>
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      render: (w) => {
        let badgeStatus: "completed" | "pending" | "canceled" | "active" = "active";
        if (w.status === "completed") {
          badgeStatus = "completed";
        } else if (w.status === "compensated") {
          badgeStatus = "pending";
        } else if (w.status === "failed") {
          badgeStatus = "canceled";
        }

        return <StatusBadge status={badgeStatus} />;
      },
    },
    {
      key: "steps",
      header: "Steps",
      render: (w) => (
        <div className="flex flex-wrap gap-1">
          {w.executedSteps.length === 0 ? (
            <span className="text-xs text-slate-400">—</span>
          ) : (
            w.executedSteps.map((step) => (
              <Badge key={step} variant="neutral">
                {step}
              </Badge>
            ))
          )}
        </div>
      ),
    },
    {
      key: "durationMs",
      header: "Duration",
      sortable: true,
      render: (w) => (
        <span className="font-mono text-xs text-slate-600">
          {w.durationMs !== null ? `${w.durationMs}ms` : "—"}
        </span>
      ),
    },
    {
      key: "createdAt",
      header: "Started",
      sortable: true,
      align: "right",
      nowrap: true,
      render: (w) => <span className="text-xs text-slate-500">{formatDateTime(w.createdAt)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflow Executions"
        description="Inspect Saga workflow runs, executed steps, and rollback compensations."
        actions={
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        }
      />

      <DataTable
        rows={query.data?.executions ?? []}
        columns={columns}
        rowKey={(w) => w.id}
        onRowClick={(w) => detailDrawer.open(w)}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        count={query.data?.count ?? 0}
        limit={DEFAULT_PAGE_SIZE}
        offset={list.offset}
        onPageChange={list.setOffset}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="workflow execution"
        filterDefinitions={FILTER_DEFINITIONS}
        filterValues={filterValues}
        onFilterValuesChange={list.setFilters}
        onClearAllFilters={() => list.clearFilters(WORKFLOW_FILTER_KEYS)}
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No workflow executions yet"
        emptyDescription="Recent checkouts, shipments, and refunds appear here."
      />

      <Drawer
        open={detailDrawer.isOpen}
        onClose={detailDrawer.close}
        title={selected?.workflowName ?? "Execution"}
        description={selected?.id}
      >
        {selected && (
          <div className="space-y-5 text-xs">
            <Card className="space-y-2 p-4">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status</span>
                <Badge variant={getWorkflowStatusVariant(selected.status)}>{selected.status}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Duration</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selected.durationMs !== null ? `${selected.durationMs}ms` : "Running"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Started</span>
                <span className="text-slate-700">{formatDateTime(selected.createdAt)}</span>
              </div>
              {selected.finishedAt && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Finished</span>
                  <span className="text-slate-700">{formatDateTime(selected.finishedAt)}</span>
                </div>
              )}
            </Card>

            {selected.errorMessage && (
              <div className="rounded-xl bg-rose-50 p-3.5 text-rose-800">
                <p className="font-semibold">Error</p>
                <p className="mt-1 break-words font-mono">{selected.errorMessage}</p>
              </div>
            )}

            <div className="space-y-2">
              <p className="font-semibold text-slate-900">
                Executed Steps ({selected.executedSteps.length})
              </p>
              <ol className="space-y-1.5">
                {selected.executedSteps.map((step, idx) => (
                  <li
                    key={step}
                    className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 font-mono text-slate-700"
                  >
                    <span className="shrink-0 text-slate-400">{idx + 1}.</span>
                    <span className="min-w-0 break-all">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {selected.compensations.length > 0 && (
              <div className="space-y-2">
                <p className="font-semibold text-slate-900">
                  LIFO Compensations ({selected.compensations.length})
                </p>
                <ul className="space-y-1.5">
                  {selected.compensations.map((comp) => (
                    <li
                      key={`${comp.stepName}-${comp.status}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-amber-50/70 px-3 py-2"
                    >
                      <span className="min-w-0 break-all font-mono text-slate-800">
                        {comp.stepName}
                      </span>
                      <Badge
                        variant={comp.status === "compensated" ? "warning" : "danger"}
                        className="shrink-0"
                      >
                        {comp.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
