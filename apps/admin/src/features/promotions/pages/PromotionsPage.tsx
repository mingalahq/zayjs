import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconPlayerPause as Pause,
  IconPencil as Pencil,
  IconPlayerPlay as Play,
  IconPlus as Plus,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { PromotionDTO } from "@zay/types";
import { Button, Drawer, Field, Input, PageHeader, Select, StatusBadge } from "@zay/ui";
import { useCallback, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import { RowActionsMenu } from "@/shared/components/RowActionsMenu";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { CREATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatMinorAmount } from "@/shared/lib/format";
import { useCampaigns } from "@/features/settings/hooks/useCatalogAndOperations";
import { usePromotionMutations, usePromotionsList } from "../hooks/usePromotions";
import { type PromotionFormValues, promotionFormSchema } from "../schemas/promotion-schema";

type PromotionOverlay = { type: "create" } | { type: "edit"; promotion: PromotionDTO };

const VALUE_TYPE_OPTIONS = [
  { value: "percentage", label: "Percentage (%)" },
  { value: "fixed", label: "Fixed Amount (minor units)" },
];

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "draft", label: "Draft" },
  { value: "inactive", label: "Inactive" },
];

const FILTER_DEFINITIONS: readonly DataTableFilterDefinition[] = [
  { key: "status", label: "Status", type: "select", options: STATUS_OPTIONS, searchable: false },
  {
    key: "type",
    label: "Type",
    type: "select",
    options: [
      { value: "standard", label: "Standard" },
      { value: "buyget", label: "Buy X Get Y" },
    ],
    searchable: false,
  },
  { key: "created", label: "Created", type: "date-range" },
];

const PROMOTION_FILTER_KEYS = ["status", "type", ...CREATED_DATE_FILTER_KEYS] as const;

export function PromotionsPage() {
  const confirm = useConfirm();
  const list = useListParams();
  const overlay = useDisclosure<PromotionOverlay>();

  const statusFilter = list.getFilter("status");
  const typeFilter = list.getFilter("type");
  const createdPreset = list.getFilter("created_preset");
  const createdAfter = list.getFilter("created_after");
  const createdBefore = list.getFilter("created_before");
  const isDrawerOpen = overlay.isOpen;
  const editing = overlay.data?.type === "edit" ? overlay.data.promotion : null;

  const filterValues = {
    status: statusFilter,
    type: typeFilter,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
  };

  const { data, isLoading, error, refetch } = usePromotionsList({
    limit: DEFAULT_PAGE_SIZE,
    offset: list.offset,
    q: list.debouncedSearch || undefined,
    status: statusFilter || undefined,
    type: typeFilter || undefined,
    createdAfter: createdAfter || undefined,
    createdBefore: createdBefore || undefined,
    sort: list.sortKey || undefined,
    direction: list.sortDirection,
  });
  const { saveMutation, toggleMutation, deleteMutation } = usePromotionMutations();
  const campaignsQuery = useCampaigns({});
  const campaigns = campaignsQuery.data?.campaigns ?? [];

  const campaignNameById = useMemo(
    () => new Map(campaigns.map((c) => [c.id, c.name])),
    [campaigns],
  );

  const campaignOptions = useMemo(
    () => [
      { value: "", label: "None" },
      ...campaigns.map((c) => ({
        value: c.id,
        label: `${c.name} (${c.budgetUsed} / ${c.budgetLimit ?? "∞"} ${c.budgetType})`,
      })),
    ],
    [campaigns],
  );

  const form = useForm<PromotionFormValues>({
    resolver: zodResolver(promotionFormSchema),
    defaultValues: {
      code: "",
      valueType: "percentage",
      value: 0,
      currencyCode: ADMIN_DEFAULTS.currencyCode,
      status: "active",
      campaignId: "",
    },
  });

  const openPromotionDrawer = useCallback(
    (promotion?: PromotionDTO) => {
      form.reset({
        code: promotion?.code ?? "",
        valueType: promotion?.valueType ?? "percentage",
        value: promotion?.value ?? 0,
        currencyCode: promotion?.currencyCode ?? ADMIN_DEFAULTS.currencyCode,
        status: promotion?.status ?? "active",
        campaignId: promotion?.campaignId ?? "",
      });
      overlay.open(promotion ? { type: "edit", promotion } : { type: "create" });
    },
    [form, overlay.open],
  );

  const rows = data?.promotions ?? [];

  const handleSubmit = async (vals: PromotionFormValues) => {
    await saveMutation.mutateAsync({
      id: editing?.id,
      payload: {
        code: vals.code,
        valueType: vals.valueType,
        value: vals.value,
        currencyCode:
          vals.valueType === "fixed"
            ? vals.currencyCode.toLowerCase() || ADMIN_DEFAULTS.currencyCode
            : null,
        status: vals.status,
        campaignId: vals.campaignId || null,
        usageLimit: null,
      },
    });
    overlay.close();
  };

  const watchValueType = form.watch("valueType");

  const { mutate: togglePromotion } = toggleMutation;
  const { mutateAsync: deletePromotionAsync, isPending: isDeletingPromotion } = deleteMutation;

  const columns = useMemo<DataTableColumn<PromotionDTO>[]>(
    () => [
      {
        key: "code",
        header: "Code",
        sortable: true,
        maxWidth: 220,
        text: (p) => p.code,
        render: (p) => <span className="font-mono font-semibold text-slate-900">{p.code}</span>,
      },
      {
        key: "discount",
        header: "Discount",
        sortable: true,
        render: (p) => (
          <span className="text-xs font-medium tabular-nums text-slate-700">
            {p.valueType === "percentage"
              ? `${p.value}% OFF`
              : `${formatMinorAmount(p.value, p.currencyCode ?? ADMIN_DEFAULTS.currencyCode)} OFF`}
          </span>
        ),
      },
      {
        key: "campaign",
        header: "Campaign",
        render: (p) => {
          const name = p.campaignId ? campaignNameById.get(p.campaignId) : undefined;
          return name ? (
            <span className="text-xs text-slate-700">{name}</span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          );
        },
      },
      {
        key: "usage",
        header: "Used",
        sortable: true,
        render: (p) => <span className="text-xs tabular-nums text-slate-600">{p.usageCount}</span>,
      },
      {
        key: "status",
        header: "Status",
        sortable: true,
        render: (p) => <StatusBadge status={p.status} />,
      },
      {
        key: "actions",
        header: "",
        align: "right",
        render: (p) => (
          <PermissionGate permission="products:write">
            <RowActionsMenu
              ariaLabel={`Actions for promotion ${p.code}`}
              groups={[
                [
                  {
                    label: "Edit",
                    icon: <Pencil className="h-3.5 w-3.5" />,
                    onSelect: () => openPromotionDrawer(p),
                  },
                  {
                    label: p.status === "active" ? "Pause" : "Activate",
                    icon:
                      p.status === "active" ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      ),
                    onSelect: () => togglePromotion(p),
                  },
                ],
                [
                  {
                    disabled: isDeletingPromotion,
                    destructive: true,
                    label: "Delete",
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    onSelect: () => {
                      void confirm({
                        title: "Delete Promotion",
                        description: `Delete promo code "${p.code}"? Customers will no longer be able to redeem it. This cannot be undone.`,
                        confirmLabel: "Delete",
                        onConfirm: async () => {
                          await deletePromotionAsync(p.id);
                        },
                      });
                    },
                  },
                ],
              ]}
            />
          </PermissionGate>
        ),
      },
    ],
    [
      campaignNameById,
      confirm,
      deletePromotionAsync,
      isDeletingPromotion,
      openPromotionDrawer,
      togglePromotion,
    ],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Promotions"
        description="Create and manage discount codes."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={() => openPromotionDrawer()}>
              <Plus className="h-4 w-4" />
              Create
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(p) => p.id}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        count={data?.count ?? rows.length}
        limit={DEFAULT_PAGE_SIZE}
        offset={list.offset}
        onPageChange={list.setOffset}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        searchableName="promotion code"
        filterDefinitions={FILTER_DEFINITIONS}
        filterValues={filterValues}
        onFilterValuesChange={list.setFilters}
        onClearAllFilters={() => list.clearFilters(PROMOTION_FILTER_KEYS)}
        emptyTitle="No promotions found"
        emptyDescription="Create a promo code to offer discounts."
      />

      <Drawer
        open={isDrawerOpen}
        onClose={overlay.close}
        title={editing ? "Edit Promotion" : "Create Promotion"}
        footer={
          <>
            <Button variant="secondary" onClick={overlay.close}>
              Cancel
            </Button>
            <Button type="submit" form="promotion-form" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </>
        }
      >
        <form
          id="promotion-form"
          onSubmit={form.handleSubmit(handleSubmit)}
          className="space-y-4"
          noValidate
        >
          <Field label="Promo Code" required error={form.formState.errors.code?.message}>
            <Input {...form.register("code")} placeholder="WELCOME15" className="uppercase" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Discount Type">
              <Controller
                control={form.control}
                name="valueType"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => field.onChange(v)}
                    options={VALUE_TYPE_OPTIONS}
                  />
                )}
              />
            </Field>
            <Field
              label={watchValueType === "percentage" ? "Percent (%)" : "Amount (minor units)"}
              required
              error={form.formState.errors.value?.message}
            >
              <Input type="number" min={1} {...form.register("value")} />
            </Field>
          </div>
          {watchValueType === "fixed" && (
            <Field label="Currency">
              <Controller
                control={form.control}
                name="currencyCode"
                render={({ field }) => (
                  <CurrencyCombobox
                    scope="store"
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    ariaLabel="Promotion Currency"
                  />
                )}
              />
            </Field>
          )}
          <Field
            label="Campaign"
            hint="Optional shared budget & schedule across promotions"
            error={form.formState.errors.campaignId?.message}
          >
            <Controller
              control={form.control}
              name="campaignId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => field.onChange(v)}
                  options={campaignOptions}
                />
              )}
            />
          </Field>
          <Field label="Status">
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => field.onChange(v)}
                  options={STATUS_OPTIONS}
                />
              )}
            />
          </Field>
        </form>
      </Drawer>
    </div>
  );
}
