import { PluginSlot } from "@zay/admin-sdk";
import type { OrderDTO } from "@zay/types";
import { PageHeader, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useRegionsList, useSalesChannelsList } from "@/features/settings/hooks/useSettings";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { CREATED_DATE_FILTER_KEYS, UPDATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import { useOrdersList } from "../hooks/useOrders";

const PAYMENT_STATUS_OPTIONS = [
  { value: "authorized", label: "Authorized" },
  { value: "captured", label: "Captured" },
  { value: "partially_refunded", label: "Partially Refunded" },
  { value: "refunded", label: "Refunded" },
  { value: "pending", label: "Pending" },
  { value: "canceled", label: "Canceled" },
] as const;

const FULFILLMENT_STATUS_OPTIONS = [
  { value: "not_fulfilled", label: "Not Fulfilled" },
  { value: "partially_fulfilled", label: "Partially Fulfilled" },
  { value: "fulfilled", label: "Fulfilled" },
  { value: "shipped", label: "Shipped" },
  { value: "delivered", label: "Delivered" },
  { value: "canceled", label: "Canceled" },
] as const;

const ORDER_FILTER_KEYS = [
  "region_id",
  "sales_channel_id",
  "paymentStatus",
  "fulfillmentStatus",
  ...CREATED_DATE_FILTER_KEYS,
  ...UPDATED_DATE_FILTER_KEYS,
] as const;

const ORDER_COLUMNS: DataTableColumn<OrderDTO>[] = [
  {
    key: "displayId",
    header: "Order",
    sortable: true,
    sortValue: (o) => o.displayId,
    render: (o) => (
      <span className="font-semibold tabular-nums text-slate-900">
        {formatOrderNumber(o.displayId)}
      </span>
    ),
  },
  {
    key: "date",
    header: "Placed",
    nowrap: true,
    sortable: true,
    sortValue: (o) => o.createdAt,
    render: (o) => <span className="text-slate-700">{formatDateTime(o.createdAt)}</span>,
  },
  {
    key: "customer",
    header: "Customer",
    maxWidth: 220,
    text: (o) => o.email ?? "Guest",
    render: (o) => <span className="text-slate-700">{o.email ?? "Guest"}</span>,
  },
  {
    key: "payment",
    header: "Payment",
    render: (o) => <StatusBadge status={o.paymentStatus} />,
  },
  {
    key: "fulfillment",
    header: "Fulfillment",
    render: (o) => <StatusBadge status={o.fulfillmentStatus} />,
  },
  {
    key: "total",
    header: "Total",
    align: "right",
    render: (o) => (
      <span className="font-semibold tabular-nums text-slate-900">
        {formatMinorAmount(o.total, o.currencyCode)}
      </span>
    ),
  },
];

export function OrdersPage() {
  const navigate = useNavigate();
  const {
    search,
    debouncedSearch,
    offset,
    sortKey,
    sortDirection,
    setSearch,
    setOffset,
    setSort,
    getFilter,
    setFilters,
    clearFilters,
  } = useListParams();

  const regionId = getFilter("region_id");
  const salesChannelId = getFilter("sales_channel_id");
  const paymentStatus = getFilter("paymentStatus");
  const fulfillmentStatus = getFilter("fulfillmentStatus");
  const createdPreset = getFilter("created_preset");
  const createdAfter = getFilter("created_after");
  const createdBefore = getFilter("created_before");
  const updatedPreset = getFilter("updated_preset");
  const updatedAfter = getFilter("updated_after");
  const updatedBefore = getFilter("updated_before");

  const { data: regionsData } = useRegionsList();
  const { data: channelsData } = useSalesChannelsList();

  const filterDefinitions = useMemo<DataTableFilterDefinition[]>(() => {
    const regionOptions = (regionsData?.regions ?? []).map((r) => ({
      value: r.id,
      label: r.name,
    }));
    const salesChannelOptions = (channelsData?.sales_channels ?? []).map((sc) => ({
      value: sc.id,
      label: sc.name,
    }));

    return [
      {
        key: "region_id",
        label: "Region",
        type: "select",
        options: regionOptions,
        searchable: true,
      },
      {
        key: "sales_channel_id",
        label: "Sales Channel",
        type: "select",
        options: salesChannelOptions,
        searchable: true,
      },
      {
        key: "paymentStatus",
        label: "Payment",
        type: "select",
        options: PAYMENT_STATUS_OPTIONS,
        searchable: false,
      },
      {
        key: "fulfillmentStatus",
        label: "Fulfillment",
        type: "select",
        options: FULFILLMENT_STATUS_OPTIONS,
        searchable: false,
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
  }, [regionsData?.regions, channelsData?.sales_channels]);

  const filterValues = {
    region_id: regionId,
    sales_channel_id: salesChannelId,
    paymentStatus,
    fulfillmentStatus,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
    updated_preset: updatedPreset,
    updated_after: updatedAfter,
    updated_before: updatedBefore,
  };

  const { data, isLoading, error, refetch } = useOrdersList({
    q: debouncedSearch,
    regionId,
    salesChannelId,
    paymentStatus,
    fulfillmentStatus,
    createdAfter,
    createdBefore,
    updatedAfter,
    updatedBefore,
    limit: DEFAULT_PAGE_SIZE,
    offset,
    sort: sortKey,
    direction: sortDirection,
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Orders" description="View orders, payments, and shipments." />

      <PluginSlot name="order.list.before" />

      <DataTable
        rows={data?.orders ?? []}
        columns={ORDER_COLUMNS}
        rowKey={(o) => o.id}
        onRowClick={(o) => navigate(ROUTES.orderDetail(o.id))}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        count={data?.count ?? 0}
        limit={DEFAULT_PAGE_SIZE}
        offset={offset}
        onPageChange={setOffset}
        searchValue={search}
        onSearchChange={setSearch}
        searchableName="order number or email"
        filterDefinitions={filterDefinitions}
        filterValues={filterValues}
        onFilterValuesChange={setFilters}
        onClearAllFilters={() => clearFilters(ORDER_FILTER_KEYS)}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSortChange={(sort) => setSort(sort.key, sort.direction)}
        emptyTitle="No orders found"
        emptyDescription="New customer orders will appear right here."
      />

      <PluginSlot name="order.list.after" />
    </div>
  );
}
