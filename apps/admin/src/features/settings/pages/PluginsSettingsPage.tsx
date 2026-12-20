import { IconBlocks as Blocks, IconLink as Link2 } from "@tabler/icons-react";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import { Badge, Card, PageHeader, Skeleton } from "@zay/ui";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { QueryErrorCard } from "@/shared/components/QueryState";
import { useListParams } from "@/shared/hooks/useListParams";
import type { KernelMetaDTO } from "../api/settings.api";
import { useKernelMeta } from "../hooks/useSettings";

type ModuleLinkRow = KernelMetaDTO["links"][number];

const MODULE_LINK_COLUMNS: DataTableColumn<ModuleLinkRow>[] = [
  {
    key: "tableName",
    header: "Pivot Table",
    sortable: true,
    render: (link) => (
      <div className="flex items-center gap-2">
        <Link2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="font-mono text-xs font-medium text-slate-900">{link.tableName}</span>
      </div>
    ),
  },
  {
    key: "left",
    header: "Source",
    render: (link) =>
      link.left ? (
        <div className="flex items-center gap-1.5 text-xs">
          <Badge variant="neutral">{link.left.module}</Badge>
          <span className="font-mono text-slate-500">{link.left.entity}</span>
        </div>
      ) : (
        <span className="text-xs text-slate-400">—</span>
      ),
  },
  {
    key: "right",
    header: "Target",
    render: (link) =>
      link.right ? (
        <div className="flex items-center gap-1.5 text-xs">
          <Badge variant="accent">{link.right.module}</Badge>
          <span className="font-mono text-slate-500">{link.right.entity}</span>
        </div>
      ) : (
        <span className="text-xs text-slate-400">—</span>
      ),
  },
];

export function PluginsSettingsPage() {
  const linksList = useListParams({ queryPrefix: "links" });
  const pluginsQuery = useKernelMeta();
  const linksQuery = useKernelMeta({
    q: linksList.debouncedSearch || undefined,
    sort: linksList.sortKey || undefined,
    direction: linksList.sortDirection,
  });
  const { data, isLoading, error, refetch } = pluginsQuery;

  const renderKernelContent = () => {
    if (error) {
      return <QueryErrorCard error={error} onRetry={() => void refetch()} />;
    }

    if (isLoading || !data) {
      return (
        <div className="grid items-start gap-6 md:grid-cols-2">
          <div className="space-y-6">
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-5 w-14 rounded-full" />
              </div>
              <div className="space-y-2">
                {["fw", "db", "auth"].map((key) => (
                  <div
                    key={key}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
                  >
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="h-4 w-24" />
                  </div>
                ))}
              </div>
            </Card>
            <Card className="space-y-3">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-12 w-full rounded-xl" />
            </Card>
          </div>
          <Card className="space-y-3">
            <Skeleton className="h-5 w-40" />
            <div className="space-y-2">
              {["pay", "tax", "ful", "sto", "not"].map((key) => (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5"
                >
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-5 w-28 rounded-full" />
                </div>
              ))}
            </div>
          </Card>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="grid items-start gap-6 md:grid-cols-2">
          <div className="space-y-6">
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Kernel Runtime</h2>
                <Badge variant="success">v{data.version}</Badge>
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Framework</dt>
                  <dd className="font-medium text-slate-900">
                    {data.framework === "zay" ? ADMIN_DEFAULTS.brandName : data.framework}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Persistence</dt>
                  <dd className="font-mono text-slate-900">{data.persistence}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">Authentication</dt>
                  <dd>
                    <Badge variant={data.authEnabled ? "success" : "neutral"}>
                      {data.authEnabled ? "Active" : "Dev Header"}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </Card>

            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Loaded Plugins ({data.plugins.length})
              </h2>
              <Card className="space-y-2">
                {data.plugins.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    No plugins loaded. Load a plugin through zay.config.ts.
                  </p>
                ) : (
                  data.plugins.map((plugin) => (
                    <div
                      key={plugin.name}
                      className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Blocks className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                        <span className="min-w-0 truncate font-medium text-slate-700">
                          {plugin.name}
                        </span>
                      </div>
                      <Badge variant="neutral">v{plugin.version}</Badge>
                    </div>
                  ))
                )}
              </Card>
            </div>
          </div>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Registered Providers</h2>
            <dl className="space-y-2 text-xs">
              {Object.entries(data.providers).flatMap(([kind, ids]) =>
                ids.map((id) => (
                  <div
                    key={`${kind}:${id}`}
                    className="flex min-w-0 items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2"
                  >
                    <dt className="min-w-0 capitalize font-medium text-slate-700">{kind}</dt>
                    <dd className="shrink-0">
                      <Badge variant="accent">{id}</Badge>
                    </dd>
                  </div>
                )),
              )}
            </dl>
          </Card>
        </div>

        <div className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Module Links ({data.links.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Decoupled cross-module link tables with zero SQL foreign keys.
            </p>
          </div>
          <DataTable
            rows={linksQuery.data?.links ?? []}
            columns={MODULE_LINK_COLUMNS}
            rowKey={(link) => link.tableName}
            loading={linksQuery.isLoading}
            error={linksQuery.error}
            onRetry={() => void linksQuery.refetch()}
            count={linksQuery.data?.links.length ?? 0}
            searchValue={linksList.search}
            onSearchChange={linksList.setSearch}
            searchableName="module or link table"
            sortKey={linksList.sortKey}
            sortDirection={linksList.sortDirection}
            onSortChange={(sort) => linksList.setSort(sort.key, sort.direction)}
            emptyTitle="No module links found"
            emptyDescription="Try adjusting your search query."
          />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kernel & Plugins"
        description="Inspect loaded plugins, providers, and links."
      />

      {renderKernelContent()}
    </div>
  );
}
