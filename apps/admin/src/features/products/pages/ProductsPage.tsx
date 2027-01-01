import { IconPlus as Plus } from "@tabler/icons-react";
import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { ProductDTO } from "@zay/types";
import { Badge, Button, PageHeader, StatusBadge } from "@zay/ui";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSalesChannelsList } from "@/features/settings/hooks/useSettings";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { CREATED_DATE_FILTER_KEYS, UPDATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatMinorAmount } from "@/shared/lib/format";
import { CreateProductDrawer } from "../components/CreateProductDrawer";
import { useCollectionsList, useProductsList } from "../hooks/useProducts";

const PRODUCT_STATUS_OPTIONS = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "proposed", label: "Proposed" },
  { value: "rejected", label: "Rejected" },
] as const;

const PRODUCT_FILTER_KEYS = [
  "status",
  "sales_channel_id",
  "collection_id",
  ...CREATED_DATE_FILTER_KEYS,
  ...UPDATED_DATE_FILTER_KEYS,
] as const;

function ProductThumbnail({ src, title }: { src?: string | null; title: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  if (showImage && src) {
    return (
      <img
        src={src}
        alt={title}
        onError={() => setFailedSrc(src)}
        className="h-9 w-9 shrink-0 rounded-lg border border-slate-200/80 object-cover"
      />
    );
  }

  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-400">
      {title.charAt(0).toUpperCase()}
    </div>
  );
}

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
        <ProductThumbnail src={p.thumbnail} title={p.title} />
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
  const salesChannelId = list.getFilter("sales_channel_id");
  const collectionId = list.getFilter("collection_id");
  const createdPreset = list.getFilter("created_preset");
  const createdAfter = list.getFilter("created_after");
  const createdBefore = list.getFilter("created_before");
  const updatedPreset = list.getFilter("updated_preset");
  const updatedAfter = list.getFilter("updated_after");
  const updatedBefore = list.getFilter("updated_before");

  const { data: channelsData } = useSalesChannelsList();
  const { data: collectionsData } = useCollectionsList({});

  const filterDefinitions = useMemo<DataTableFilterDefinition[]>(() => {
    const channelOptions = (channelsData?.sales_channels ?? []).map((sc) => ({
      value: sc.id,
      label: sc.name,
    }));
    const collectionOptions = (collectionsData?.collections ?? []).map((col) => ({
      value: col.id,
      label: col.title,
    }));

    return [
      {
        key: "status",
        label: "Status",
        type: "select",
        options: PRODUCT_STATUS_OPTIONS,
        searchable: false,
      },
      {
        key: "sales_channel_id",
        label: "Sales Channel",
        type: "select",
        options: channelOptions,
        searchable: true,
      },
      {
        key: "collection_id",
        label: "Collection",
        type: "select",
        options: collectionOptions,
        searchable: true,
      },
      {
        key: "created",
        label: "Created",
        type: "date-range",
      },
      {
        key: "updated",
        label: "Updated",
        type: "date-range",
      },
    ];
  }, [channelsData?.sales_channels, collectionsData?.collections]);

  const filterValues = {
    status: statusFilter,
    sales_channel_id: salesChannelId,
    collection_id: collectionId,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
    updated_preset: updatedPreset,
    updated_after: updatedAfter,
    updated_before: updatedBefore,
  };

  const { data, isLoading, error, refetch } = useProductsList({
    q: list.debouncedSearch,
    status: statusFilter,
    salesChannelId,
    collectionId,
    createdAfter,
    createdBefore,
    updatedAfter,
    updatedBefore,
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
        onRowClick={(p) => navigate(ROUTES.productDetail(p.id))}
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
        filterDefinitions={filterDefinitions}
        filterValues={filterValues}
        onFilterValuesChange={list.setFilters}
        onClearAllFilters={() => list.clearFilters(PRODUCT_FILTER_KEYS)}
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
        onCreated={(productId) => navigate(ROUTES.productDetail(productId))}
      />
    </div>
  );
}
