import { IconBlocks as Blocks, IconLink as Link2 } from "@tabler/icons-react";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import { Badge, Card, PageHeader, Skeleton } from "@zay/ui";
import { useMemo, useState } from "react";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { QueryErrorCard } from "@/shared/components/QueryState";
import type { KernelMetaDTO } from "../api/settings.api";
import { useKernelMeta } from "../hooks/useSettings";

type ModuleLinkRow = KernelMetaDTO["links"][number];

const MODULE_LINK_COLUMNS: DataTableColumn<ModuleLinkRow>[] = [
  {
    key: "tableName",
    header: "Pivot Table",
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
  const [linkSearch, setLinkSearch] = useState("");
  const { data, isLoading, error, refetch } = useKernelMeta();

  const filteredLinks = useMemo(() => {
    const links = data?.links ?? [];
    const q = linkSearch.trim().toLowerCase();

    if (!q) {
      return links;
    }

    return links.filter((link) => {
      const haystack = [
        link.tableName,
        link.left?.module ?? "",
        link.left?.entity ?? "",
        link.right?.module ?? "",
        link.right?.entity ?? "",
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [data?.links, linkSearch]);

  const renderKernelContent = () => {
    if (error) {
      return <QueryErrorCard error={error} onRetry={() => void refetch()} />;
    }

    if (isLoading || !data) {
      return (
        <div className="grid gap-6 md:grid-cols-2">
          <Card className="space-y-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-20 w-full" />
          </Card>
          <Card className="space-y-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-20 w-full" />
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
                <div className="flex justify-between">
                  <dt className="text-slate-500">Framework</dt>
                  <dd className="font-medium text-slate-900">
                    {data.framework === "zay" ? ADMIN_DEFAULTS.brandName : data.framework}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Persistence</dt>
                  <dd className="font-mono text-slate-900">{data.persistence}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Authentication</dt>
                  <dd>
                    <Badge variant={data.authEnabled ? "success" : "neutral"}>
                      {data.authEnabled ? "Active" : "Dev Header"}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </Card>

            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Loaded Plugins ({data.plugins.length})
              </h2>
              {data.plugins.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No external plugins loaded in zay.config.ts. Scaffold one with{" "}
                  <code className="font-mono">npx create-zay-plugin</code>.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.plugins.map((pl) => (
                    <div
                      key={pl.name}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                    >
                      <span className="flex items-center gap-2 font-medium text-slate-900">
                        <Blocks className="h-3.5 w-3.5 text-indigo-600" />
                        {pl.name}
                      </span>
                      <Badge variant="neutral">v{pl.version}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Registered Providers</h2>
            <div className="space-y-2">
              {Object.entries(data.providers).map(([kind, ids]) => (
                <div
                  key={kind}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-medium capitalize text-slate-700">{kind}</span>
                  <div className="flex flex-wrap gap-1">
                    {ids.map((id) => (
                      <Badge key={id} variant="accent">
                        {id}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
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
            rows={filteredLinks}
            columns={MODULE_LINK_COLUMNS}
            rowKey={(link) => link.tableName}
            searchValue={linkSearch}
            onSearchChange={setLinkSearch}
            searchPlaceholder="Search links or modules..."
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
