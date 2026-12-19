import { IconPlus as Plus } from "@tabler/icons-react";
import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { ProductDTO } from "@zay/types";
import { Badge, Button, PageHeader, StatusBadge } from "@zay/ui";
import { useNavigate } from "react-router-dom";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatMinorAmount } from "@/shared/lib/format";
import { CreateProductDrawer } from "../components/CreateProductDrawer";
import { useProductsList } from "../hooks/useProducts";

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
];

const PRODUCT_COLUMNS: DataTableColumn<ProductDTO>[] = [
  {
    key: "product",
    header: "Product",
    maxWidth: 220,
    text: (p) => `${p.title} /${p.handle}`,
    sortable: true,
    sortValue: (p) => p.title,
    render: (p) => (
      <div className="flex min-w-0 items-center gap-3">
        {p.thumbnail ? (
          <img
            src={p.thumbnail}
            alt={p.title}
            className="h-9 w-9 rounded-lg border border-slate-200/80 object-cover"
          />
        ) : (
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-400">
            {p.title.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{p.title}</p>
          <p className="truncate text-xs text-slate-400">/{p.handle}</p>
        </div>
      </div>
    ),
  },
  {
    key: "status",
    header: "Status",
    render: (p) => <StatusBadge status={p.status} />,
  },
  {
    key: "variants",
    header: "Variants",
    render: (p) => <span className="text-slate-600">{p.variants.length}</span>,
  },
  {
    key: "channels",
    header: "Sales Channels",
    render: (p) => (
      <div className="flex flex-wrap gap-1">
        {(p.salesChannels ?? []).map((sc) => (
          <Badge key={sc.id} variant="accent">
            {sc.name}
          </Badge>
        ))}
      </div>
    ),
  },
  {
    key: "price",
    header: "USD Price",
    align: "right",
    render: (p) => (
      <span className="font-semibold tabular-nums text-slate-900">
        {formatMinorAmount(p.variants[0]?.calculatedPrice?.calculatedAmount)}
      </span>
    ),
  },
];

export function ProductsPage() {
  const navigate = useNavigate();
  const canWrite = useCanPermission("products:write");
  const list = useListParams();
  const createDrawer = useDisclosure();
  const statusFilter = list.getFilter("status");

  const { data, isLoading, error, refetch } = useProductsList({
    q: list.debouncedSearch,
    status: statusFilter,
    limit: DEFAULT_PAGE_SIZE,
    offset: list.offset,
    sort: list.sortKey,
    direction: list.sortDirection,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products"
        description="Manage products, variants, and pricing."
        actions={
          <Button disabled={!canWrite} onClick={createDrawer.open}>
            <Plus className="h-4 w-4" />
            Create Product
          </Button>
        }
      />

      <PluginSlot name="product.list.before" />

      <DataTable
        rows={data?.products ?? []}
        columns={PRODUCT_COLUMNS}
        rowKey={(p) => p.id}
        onRowClick={(p) => navigate(`/products/${p.id}`)}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        count={data?.count ?? 0}
        limit={DEFAULT_PAGE_SIZE}
        offset={list.offset}
        onPageChange={list.setOffset}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        searchableName="product title, handle, or SKU"
        filters={STATUS_FILTERS}
        activeFilter={statusFilter}
        onFilterChange={(val) => list.setFilter("status", val)}
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        emptyTitle="No products found"
        emptyDescription="Add your first product to get started."
      />

      <PluginSlot name="product.list.after" />

      <CreateProductDrawer
        open={createDrawer.isOpen}
        onClose={createDrawer.close}
        onCreated={(productId) => navigate(`/products/${productId}`)}
      />
    </div>
  );
}
