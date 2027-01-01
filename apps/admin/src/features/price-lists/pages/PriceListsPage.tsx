import { zodResolver } from "@hookform/resolvers/zod";
import { IconPercentage as Percent, IconPlus as Plus } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import type { PriceListDTO } from "@zay/types";
import {
  Badge,
  Button,
  DateTimePicker,
  Drawer,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from "@zay/ui";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import type { DataTableFilterDefinition } from "@/shared/components/DataTableFilters";
import { CREATED_DATE_FILTER_KEYS } from "@/shared/constants/filters";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { useListParams } from "@/shared/hooks/useListParams";
import { formatDateTime } from "@/shared/lib/format";
import { useCreatePriceList, usePriceLists } from "../hooks/usePriceLists";
import {
  type CreatePriceListFormValues,
  createPriceListFormSchema,
} from "../schemas/price-list-schema";

const TYPE_OPTIONS = [
  { value: "sale", label: "Sale (lowest wins)" },
  { value: "override", label: "Override" },
];

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "draft", label: "Draft" },
];

const COLUMNS: DataTableColumn<PriceListDTO>[] = [
  {
    key: "title",
    header: "Price List",
    sortable: true,
    maxWidth: 220,
    text: (pl) => (pl.description ? `${pl.title} - ${pl.description}` : pl.title),
    render: (pl) => (
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          <Percent className="h-4 w-4" />
        </div>
        <div>
          <p className="font-medium text-slate-900">{pl.title}</p>
          {pl.description && <p className="text-xs text-slate-500">{pl.description}</p>}
        </div>
      </div>
    ),
  },
  {
    key: "type",
    header: "Type",
    sortable: true,
    render: (pl) => <Badge variant={pl.type === "sale" ? "accent" : "neutral"}>{pl.type}</Badge>,
  },
  {
    key: "status",
    header: "Status",
    sortable: true,
    render: (pl) => <StatusBadge status={pl.status} />,
  },
  {
    key: "prices",
    header: "Overrides",
    sortable: true,
    render: (pl) => <span className="text-xs text-slate-600">{pl.prices.length} price(s)</span>,
  },
  {
    key: "window",
    header: "Schedule",
    align: "right",
    nowrap: true,
    sortable: true,
    render: (pl) => (
      <span className="text-xs text-slate-500">
        {pl.startsAt ? formatDateTime(pl.startsAt) : "Immediate"} →{" "}
        {pl.endsAt ? formatDateTime(pl.endsAt) : "No end"}
      </span>
    ),
  },
];

const FILTER_DEFINITIONS: readonly DataTableFilterDefinition[] = [
  {
    key: "status",
    label: "Status",
    type: "select",
    options: [
      { value: "active", label: "Active" },
      { value: "draft", label: "Draft" },
    ],
    searchable: false,
  },
  {
    key: "type",
    label: "Type",
    type: "select",
    options: [
      { value: "sale", label: "Sale" },
      { value: "override", label: "Override" },
    ],
    searchable: false,
  },
  { key: "created", label: "Created", type: "date-range" },
];

const PRICE_LIST_FILTER_KEYS = ["status", "type", ...CREATED_DATE_FILTER_KEYS] as const;

export function PriceListsPage() {
  const navigate = useNavigate();
  const createDrawer = useDisclosure();
  const list = useListParams();

  const statusFilter = list.getFilter("status");
  const typeFilter = list.getFilter("type");
  const createdPreset = list.getFilter("created_preset");
  const createdAfter = list.getFilter("created_after");
  const createdBefore = list.getFilter("created_before");

  const filterValues = {
    status: statusFilter,
    type: typeFilter,
    created_preset: createdPreset,
    created_after: createdAfter,
    created_before: createdBefore,
  };

  const { data, isLoading, error, refetch } = usePriceLists({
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
  const createMutation = useCreatePriceList();

  const form = useForm<CreatePriceListFormValues>({
    resolver: zodResolver(createPriceListFormSchema),
    defaultValues: {
      title: "",
      description: "",
      type: "sale",
      status: "active",
      startsAt: "",
      endsAt: "",
    },
  });

  useEffect(() => {
    if (createDrawer.isOpen) {
      form.reset();
    }
  }, [createDrawer.isOpen, form]);

  async function onCreate(vals: CreatePriceListFormValues) {
    const result = await createMutation.mutateAsync({
      title: vals.title,
      description: vals.description || null,
      type: vals.type,
      status: vals.status,
      startsAt: vals.startsAt ? new Date(vals.startsAt).toISOString() : null,
      endsAt: vals.endsAt ? new Date(vals.endsAt).toISOString() : null,
    });
    createDrawer.close();
    navigate(ROUTES.priceListDetail(result.price_list.id));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Price Lists"
        description="Manage sale and custom price overrides."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={createDrawer.open}>
              <Plus className="h-4 w-4" />
              Create Price List
            </Button>
          </PermissionGate>
        }
      />

      <DataTable
        rows={data?.price_lists ?? []}
        columns={COLUMNS}
        rowKey={(p) => p.id}
        onRowClick={(p) => navigate(ROUTES.priceListDetail(p.id))}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        count={data?.count ?? data?.price_lists.length ?? 0}
        limit={DEFAULT_PAGE_SIZE}
        offset={list.offset}
        onPageChange={list.setOffset}
        searchValue={list.search}
        onSearchChange={list.setSearch}
        sortKey={list.sortKey}
        sortDirection={list.sortDirection}
        onSortChange={(sort) => list.setSort(sort.key, sort.direction)}
        searchableName="price list name"
        filterDefinitions={FILTER_DEFINITIONS}
        filterValues={filterValues}
        onFilterValuesChange={list.setFilters}
        onClearAllFilters={() => list.clearFilters(PRICE_LIST_FILTER_KEYS)}
        emptyTitle="No price lists yet"
        emptyDescription="Create a price list to discount products."
      />

      <Drawer
        open={createDrawer.isOpen}
        onClose={createDrawer.close}
        title="Create Price List"
        footer={
          <>
            <Button variant="secondary" onClick={createDrawer.close}>
              Cancel
            </Button>
            <Button type="submit" form="create-pricelist-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create Price List"}
            </Button>
          </>
        }
      >
        <form
          id="create-pricelist-form"
          onSubmit={form.handleSubmit(onCreate)}
          className="space-y-4"
          noValidate
        >
          <Field label="Title" required error={form.formState.errors.title?.message}>
            <Input {...form.register("title")} placeholder="e.g. Black Friday Sale" />
          </Field>
          <Field label="Description" htmlFor="price-list-description">
            <Textarea id="price-list-description" rows={2} {...form.register("description")} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Type">
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => field.onChange(v)}
                    options={TYPE_OPTIONS}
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
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Starts At">
              <Controller
                control={form.control}
                name="startsAt"
                render={({ field }) => (
                  <DateTimePicker
                    aria-label="Starts At"
                    value={field.value ?? ""}
                    onValueChange={field.onChange}
                    max={form.watch("endsAt") || undefined}
                  />
                )}
              />
            </Field>
            <Field label="Ends At">
              <Controller
                control={form.control}
                name="endsAt"
                render={({ field }) => (
                  <DateTimePicker
                    aria-label="Ends At"
                    value={field.value ?? ""}
                    onValueChange={field.onChange}
                    min={form.watch("startsAt") || undefined}
                  />
                )}
              />
            </Field>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
