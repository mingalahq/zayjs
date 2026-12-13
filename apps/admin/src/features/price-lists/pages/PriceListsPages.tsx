import { zodResolver } from "@hookform/resolvers/zod";
import { PermissionGate } from "@zay/admin-sdk";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { PriceListDTO } from "@zay/types";
import {
  Badge,
  Button,
  Card,
  Combobox,
  type ComboboxOption,
  DateTimePicker,
  Drawer,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from "@zay/ui";
import { ArrowLeft, Percent, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useProductDetail, useProductsList } from "@/features/products/hooks/useProducts";
import { CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import { DataTable, type DataTableColumn } from "@/shared/components/DataTable";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { formatDateTime, formatMinorAmount } from "@/shared/lib/format";
import {
  useCreatePriceList,
  usePriceListDetail,
  usePriceListDetailActions,
  usePriceLists,
} from "../hooks/usePriceLists";
import {
  type AddPriceOverrideFormValues,
  addPriceOverrideFormSchema,
  type CreatePriceListFormValues,
  createPriceListFormSchema,
} from "../schemas/price-list.schema";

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
    render: (pl) => <Badge variant={pl.type === "sale" ? "accent" : "neutral"}>{pl.type}</Badge>,
  },
  {
    key: "status",
    header: "Status",
    render: (pl) => <StatusBadge status={pl.status} />,
  },
  {
    key: "prices",
    header: "Overrides",
    render: (pl) => <span className="text-xs text-slate-600">{pl.prices.length} price(s)</span>,
  },
  {
    key: "window",
    header: "Schedule",
    align: "right",
    render: (pl) => (
      <span className="text-xs text-slate-500">
        {pl.startsAt ? formatDateTime(pl.startsAt) : "Immediate"} →{" "}
        {pl.endsAt ? formatDateTime(pl.endsAt) : "No end"}
      </span>
    ),
  },
];

export function PriceListsPage() {
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const { data, isLoading, error, refetch } = usePriceLists();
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
    if (drawerOpen) {
      form.reset();
    }
  }, [drawerOpen, form]);

  async function onCreate(vals: CreatePriceListFormValues) {
    const res = await createMutation.mutateAsync({
      title: vals.title,
      description: vals.description || null,
      type: vals.type,
      status: vals.status,
      startsAt: vals.startsAt ? new Date(vals.startsAt).toISOString() : null,
      endsAt: vals.endsAt ? new Date(vals.endsAt).toISOString() : null,
    });
    setDrawerOpen(false);
    navigate(`/price-lists/${res.price_list.id}`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Price Lists"
        description="Manage sale and custom price overrides."
        actions={
          <PermissionGate permission="products:write">
            <Button onClick={() => setDrawerOpen(true)}>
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
        onRowClick={(p) => navigate(`/price-lists/${p.id}`)}
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        emptyTitle="No price lists yet"
        emptyDescription="Create a price list to discount products."
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create Price List"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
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
          <Field label="Description">
            <Textarea rows={2} {...form.register("description")} />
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

export function PriceListDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [addPriceOpen, setAddPriceOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedProductOption, setSelectedProductOption] = useState<ComboboxOption | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const debouncedProductSearch = useDebouncedValue(productSearch.trim(), 250);

  const detailQuery = usePriceListDetail(id);
  const productsQuery = useProductsList(
    { q: debouncedProductSearch || undefined, limit: 20 },
    addPriceOpen,
  );
  const selectedProductQuery = useProductDetail(selectedProductId || undefined);
  const { addPriceMutation, updateStatusMutation, deleteMutation } = usePriceListDetailActions(
    id ?? "",
  );

  const form = useForm<AddPriceOverrideFormValues>({
    resolver: zodResolver(addPriceOverrideFormSchema),
    defaultValues: { priceSetId: "", currencyCode: ADMIN_DEFAULTS.currencyCode, amount: 0 },
  });

  useEffect(() => {
    if (addPriceOpen) {
      setSelectedProductId("");
      setSelectedProductOption(null);
      setProductSearch("");
      form.reset({ priceSetId: "", currencyCode: ADMIN_DEFAULTS.currencyCode, amount: 0 });
    }
  }, [addPriceOpen, form]);

  const priceList = detailQuery.data?.price_list;

  async function onAddPrice(vals: AddPriceOverrideFormValues) {
    await addPriceMutation.mutateAsync([
      {
        priceSetId: vals.priceSetId,
        currencyCode: vals.currencyCode.toLowerCase(),
        amount: vals.amount,
      },
    ]);
    setAddPriceOpen(false);
  }

  async function handleDelete() {
    await deleteMutation.mutateAsync();
    navigate("/price-lists");
  }

  if (detailQuery.isLoading) {
    return <DetailLoadingSkeleton />;
  }

  if (detailQuery.error) {
    return <QueryErrorCard error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />;
  }

  if (!priceList) {
    return (
      <NotFoundCard
        label="Price list not found."
        backTo="/price-lists"
        backLabel="Back to Price Lists"
      />
    );
  }

  const variantOptions = (selectedProductQuery.data?.product.variants ?? [])
    .map((v) => ({
      value: typeof v.metadata?.priceSetId === "string" ? v.metadata.priceSetId : "",
      label: `${v.title} (${v.sku ?? "No SKU"})`,
    }))
    .filter((opt) => opt.value !== "");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link to="/price-lists" className="rounded-xl p-2 text-slate-500 hover:bg-slate-200/60">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold text-slate-900">{priceList.title}</h1>
              <StatusBadge status={priceList.status} />
              <Badge variant="accent">{priceList.type}</Badge>
            </div>
            {priceList.description && (
              <p className="text-xs text-slate-500">{priceList.description}</p>
            )}
          </div>
        </div>
        <PermissionGate permission="products:write">
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                updateStatusMutation.mutate(priceList.status === "active" ? "draft" : "active")
              }
            >
              {priceList.status === "active" ? "Move to Draft" : "Activate"}
            </Button>
            <Button onClick={() => setAddPriceOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Variant Price
            </Button>
            <Button variant="danger" onClick={() => void handleDelete()}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </PermissionGate>
      </div>

      <Card>
        <h2 className="text-sm font-semibold text-slate-900">
          Configured Prices ({priceList.prices.length})
        </h2>
        {priceList.prices.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No variant price overrides added yet. Click &ldquo;Add Variant Price&rdquo; to attach
            sale prices to specific product variants.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100">
            {priceList.prices.map((pr) => (
              <div key={pr.id} className="flex items-center justify-between py-3 text-sm">
                <p className="font-mono text-xs text-slate-500">{pr.priceSetId}</p>
                <div className="flex items-center gap-2">
                  <Badge variant="neutral">{pr.currencyCode.toUpperCase()}</Badge>
                  <span className="font-semibold text-slate-900">
                    {formatMinorAmount(pr.amount, pr.currencyCode)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Drawer
        open={addPriceOpen}
        onClose={() => setAddPriceOpen(false)}
        title="Add Variant Price to Price List"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddPriceOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-price-override-form"
              disabled={addPriceMutation.isPending}
            >
              {addPriceMutation.isPending ? "Adding..." : "Add Price"}
            </Button>
          </>
        }
      >
        <form
          id="add-price-override-form"
          onSubmit={form.handleSubmit(onAddPrice)}
          className="space-y-4"
          noValidate
        >
          <Field
            label="Product"
            required
            error={!selectedProductId ? form.formState.errors.priceSetId?.message : undefined}
          >
            <Combobox
              aria-label="Product"
              filterMode="server"
              value={selectedProductId || null}
              selectedOption={selectedProductOption}
              loading={productsQuery.isFetching}
              onInputValueChange={setProductSearch}
              onValueChange={(nextId) => {
                setSelectedProductId(nextId ?? "");
                const matched = (productsQuery.data?.products ?? []).find((p) => p.id === nextId);
                setSelectedProductOption(
                  matched ? { value: matched.id, label: matched.title } : null,
                );
                form.setValue("priceSetId", "");
              }}
              options={(productsQuery.data?.products ?? []).map((p) => ({
                value: p.id,
                label: p.title,
              }))}
              placeholder="Search products by title or SKU..."
              emptyMessage="No matching products."
            />
          </Field>

          {selectedProductId && (
            <Field label="Variant" required error={form.formState.errors.priceSetId?.message}>
              <Controller
                control={form.control}
                name="priceSetId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    options={variantOptions}
                    placeholder="Select variant..."
                  />
                )}
              />
            </Field>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Currency" required error={form.formState.errors.currencyCode?.message}>
              <Controller
                control={form.control}
                name="currencyCode"
                render={({ field }) => (
                  <CurrencyCombobox
                    scope="store"
                    value={field.value}
                    onChange={field.onChange}
                    invalid={Boolean(form.formState.errors.currencyCode)}
                    ariaLabel="Price List Currency"
                  />
                )}
              />
            </Field>
            <Field
              label="Amount (minor units)"
              required
              error={form.formState.errors.amount?.message}
            >
              <Input type="number" min={0} {...form.register("amount")} />
            </Field>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
