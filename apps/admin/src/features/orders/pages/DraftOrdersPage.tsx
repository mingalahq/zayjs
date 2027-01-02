import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconArrowRight as ArrowRight,
  IconCircleCheck as CheckCircle2,
  IconPlus as Plus,
  IconCircleX as XCircle,
} from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { DraftOrderDTO } from "@zay/types";
import { Button, Drawer, Field, Input, PageHeader, Select, StatusBadge } from "@zay/ui";
import { formatOrderNumber } from "@zay/utils";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { useCallback, useMemo } from "react";
import { useDraftOrderMutations } from "@/features/settings/hooks/useCatalogAndOperations";
import { useRegionsList } from "@/features/settings/hooks/useSettings";
import { useStoreSettings } from "@/features/settings/hooks/useStoreSettings";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { CREATED_DATE_FILTER_KEYS, UPDATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import { useDraftOrdersList } from "../hooks/useOrders";
import { type DraftOrderFormValues, draftOrderFormSchema } from "../schemas/order-schema";

const DRAFT_ORDER_STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "completed", label: "Completed" },
  { value: "canceled", label: "Canceled" },
] as const;

const DRAFT_ORDER_FILTER_KEYS = [
  "status",
  "region_id",
  ...CREATED_DATE_FILTER_KEYS,
  ...UPDATED_DATE_FILTER_KEYS,
] as const;

export function DraftOrdersPage() {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const createDrawer = useDisclosure();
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

  const statusFilter = getFilter("status");
  const regionId = getFilter("region_id");
  const createdPreset = getFilter("created_preset");
  const createdAfter = getFilter("created_after");
  const createdBefore = getFilter("created_before");
  const updatedPreset = getFilter("updated_preset");
  const updatedAfter = getFilter("updated_after");
  const updatedBefore = getFilter("updated_before");

  const draftsQuery = useDraftOrdersList({
    limit: DEFAULT_PAGE_SIZE,
    offset,
    q: debouncedSearch || undefined,
    status: statusFilter || undefined,
    regionId: regionId || undefined,
    createdAfter: createdAfter || undefined,
    createdBefore: createdBefore || undefined,
    updatedAfter: updatedAfter || undefined,
    updatedBefore: updatedBefore || undefined,
    sort: sortKey || undefined,
    direction: sortDirection,
  });
  const regionsQuery = useRegionsList();
  const { createMutation, convertMutation, cancelMutation } = useDraftOrderMutations();

  const regions = regionsQuery.data?.regions ?? [];
  const regionOptions = regions.map((r) => ({
    value: r.id,
    label: `${r.name} (${r.currencyCode.toUpperCase()})`,
  }));

  const filterDefinitions: DataTableFilterDefinition[] = [
    {
      key: "status",
      label: "Status",
      type: "select",
      options: DRAFT_ORDER_STATUS_OPTIONS,
      searchable: false,
    },
    {
      key: "region_id",
      label: "Region",
      type: "select",
      options: regions.map((r) => ({ value: r.id, label: r.name })),
      searchable: true,
    },
    { key: "created", label: "Created", type: "date-range" },
    { key: "updated", label: "Updated", type: "date-range" },
  ];

  const filterValues = {
    status: statusFilter,
    region_id: regionId,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
    updated_preset: updatedPreset,
    updated_after: updatedAfter,
    updated_before: updatedBefore,
  };

  const { data: storeData } = useStoreSettings({ enabled: createDrawer.isOpen });
  const defaultRegionId = useMemo(() => {
    const configuredId = storeData?.store.defaultRegionId ?? null;

    if (configuredId && regions.some((r) => r.id === configuredId)) {
      return configuredId;
    }

    return configuredId ?? regions[0]?.id ?? "";
  }, [regions, storeData?.store.defaultRegionId]);

  const form = useForm<DraftOrderFormValues>({
    resolver: zodResolver(draftOrderFormSchema),
    defaultValues: {
      regionId: defaultRegionId,
      email: "",
      itemTitle: "",
      unitPrice: 0,
      quantity: 1,
      shippingTotal: 0,
      note: "",
    },
  });

  const openCreateDrawer = () => {
    if (defaultRegionId && !form.getValues("regionId")) {
      form.setValue("regionId", defaultRegionId);
    }
    createDrawer.open();
  };

  const handleCreate = async (vals: DraftOrderFormValues) => {
    const region = regions.find((r) => r.id === vals.regionId) ?? regions[0];
    await createMutation.mutateAsync({
      regionId: vals.regionId,
      email: vals.email,
      currencyCode: region?.currencyCode ?? ADMIN_DEFAULTS.currencyCode,
      shippingTotal: vals.shippingTotal,
      note: vals.note || null,
      items: [
        {
          title: vals.itemTitle,
          unitPrice: vals.unitPrice,
          quantity: vals.quantity,
        },
      ],
    });
    createDrawer.close();
    form.reset();
  };

  const { mutateAsync: convertDraftAsync, isPending: isConverting } = convertMutation;
  const { mutateAsync: cancelDraftAsync, isPending: isCanceling } = cancelMutation;

  const handleConvert = useCallback(
    async (draft: DraftOrderDTO) => {
      try {
        const result = await convertDraftAsync(draft.id);
        navigate(ROUTES.orderDetail(result.order.id));
      } catch {
        // Error toast is already handled by useAppMutation
      }
    },
    [convertDraftAsync, navigate],
  );

  const handleCancel = useCallback(
    (draft: DraftOrderDTO) => {
      void confirm({
        title: "Cancel draft order?",
        description: `Draft ${formatOrderNumber(draft.displayId)} will be marked as canceled and can no longer be converted to an order.`,
        confirmLabel: "Cancel",
        variant: "danger",
        onConfirm: async () => {
          await cancelDraftAsync(draft.id);
        },
      });
    },
    [cancelDraftAsync, confirm],
  );

  const columns = useMemo<DataTableColumn<DraftOrderDTO>[]>(
    () => [
      {
        key: "displayId",
        header: "Draft",
        maxWidth: 220,
        text: (d) => `Draft ${formatOrderNumber(d.displayId)} - ${d.email ?? "No email"}`,
        sortable: true,
        sortValue: (d) => d.displayId,
        render: (d) => (
          <div>
            <p className="font-medium text-slate-900">Draft {formatOrderNumber(d.displayId)}</p>
            <p className="text-xs text-slate-500">{d.email ?? "No email"}</p>
          </div>
        ),
      },
      {
        key: "status",
        header: "Status",
        sortable: true,
        sortValue: (d) => d.status,
        render: (d) => {
          let badgeStatus: "completed" | "canceled" | "pending" = "pending";
          if (d.status === "completed") {
            badgeStatus = "completed";
          } else if (d.status === "canceled") {
            badgeStatus = "canceled";
          }

          return <StatusBadge status={badgeStatus} />;
        },
      },
      {
        key: "items",
        header: "Items",
        sortable: true,
        sortValue: (d) => d.items.length,
        render: (d) => (
          <span className="text-xs text-slate-600">
            {d.items.length} line(s) · {d.note || "—"}
          </span>
        ),
      },
      {
        key: "total",
        header: "Total",
        sortable: true,
        sortValue: (d) => d.total,
        render: (d) => (
          <span className="font-semibold text-slate-900">
            {formatMinorAmount(d.total, d.currencyCode)}
          </span>
        ),
      },
      {
        key: "createdAt",
        header: "Created",
        nowrap: true,
        sortable: true,
        sortValue: (d) => d.createdAt,
        render: (d) => (
          <span className="text-xs text-slate-500">{formatDateTime(d.createdAt)}</span>
        ),
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (d) => {
          if (d.status === "open") {
            return (
              <PermissionGate permission="orders:write">
                <RowActionsMenu
                  ariaLabel={`Actions for draft order ${d.id}`}
                  groups={[
                    [
                      {
                        disabled: isConverting,
                        label: "Convert to Order",
                        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                        onSelect: () => void handleConvert(d),
                      },
                    ],
                    [
                      {
                        disabled: isCanceling,
                        destructive: true,
                        label: "Cancel",
                        icon: <XCircle className="h-3.5 w-3.5" />,
                        onSelect: () => handleCancel(d),
                      },
                    ],
                  ]}
                />
              </PermissionGate>
            );
          }

          if (d.orderId) {
            const orderId = d.orderId;
            return (
              <RowActionsMenu
                ariaLabel={`Actions for draft order ${d.id}`}
                groups={[
                  [
                    {
                      label: "View Order",
                      icon: <ArrowRight className="h-3.5 w-3.5" />,
                      onSelect: () => navigate(ROUTES.orderDetail(orderId)),
                    },
                  ],
                ]}
              />
            );
          }

          return <span className="text-xs text-slate-500">Closed</span>;
        },
      },
    ],
    [handleCancel, handleConvert, isCanceling, isConverting, navigate],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Draft Orders"
        description="Create merchant quotes and convert them into live orders."
        actions={
          <PermissionGate permission="orders:write">
            <Button onClick={openCreateDrawer}>
              <Plus className="h-4 w-4" />
              Create
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={draftsQuery.data?.draft_orders ?? []}
        columns={columns}
        rowKey={(d) => d.id}
        loading={draftsQuery.isLoading}
        error={draftsQuery.error}
        onRetry={() => void draftsQuery.refetch()}
        count={draftsQuery.data?.count ?? draftsQuery.data?.draft_orders.length ?? 0}
        limit={DEFAULT_PAGE_SIZE}
        offset={offset}
        onPageChange={setOffset}
        searchValue={search}
        onSearchChange={setSearch}
        searchableName="draft order number or email"
        filterDefinitions={filterDefinitions}
        filterValues={filterValues}
        onFilterValuesChange={setFilters}
        onClearAllFilters={() => clearFilters(DRAFT_ORDER_FILTER_KEYS)}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSortChange={(sort) => setSort(sort.key, sort.direction)}
        emptyTitle="No draft orders yet"
        emptyDescription="Create a draft order for custom quotes."
      />

      <Drawer
        open={createDrawer.isOpen}
        onClose={createDrawer.close}
        title="Create Draft Order"
        footer={
          <>
            <Button variant="secondary" onClick={createDrawer.close}>
              Cancel
            </Button>
            <Button type="submit" form="draft-order-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="draft-order-form"
          onSubmit={form.handleSubmit(handleCreate)}
          className="space-y-4"
          noValidate
        >
          <Field label="Region" required error={form.formState.errors.regionId?.message}>
            <Controller
              control={form.control}
              name="regionId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => field.onChange(v)}
                  options={regionOptions}
                />
              )}
            />
          </Field>

          <Field label="Customer Email" required error={form.formState.errors.email?.message}>
            <Input type="email" {...form.register("email")} placeholder="vip@company.com" />
          </Field>

          <Field label="Line Item Title" required error={form.formState.errors.itemTitle?.message}>
            <Input {...form.register("itemTitle")} placeholder="e.g. Custom Cotton Tee Pack" />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Unit Price" required error={form.formState.errors.unitPrice?.message}>
              <Input type="number" {...form.register("unitPrice")} />
            </Field>
            <Field label="Qty" required error={form.formState.errors.quantity?.message}>
              <Input type="number" {...form.register("quantity")} />
            </Field>
            <Field label="Shipping">
              <Input type="number" {...form.register("shippingTotal")} />
            </Field>
          </div>

          <Field label="Note" hint="Optional">
            <Input {...form.register("note")} placeholder="Wholesale invoice quote" />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}
