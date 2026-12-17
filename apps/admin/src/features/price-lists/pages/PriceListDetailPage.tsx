import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconArrowLeft as ArrowLeft,
  IconPlus as Plus,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import {
  Badge,
  Button,
  Card,
  Combobox,
  type ComboboxOption,
  Drawer,
  Field,
  Input,
  Select,
  StatusBadge,
} from "@zay/ui";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useProductDetail, useProductsList } from "@/features/products/hooks/useProducts";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatMinorAmount } from "@/shared/lib/format";
import { usePriceListDetail, usePriceListDetailActions } from "../hooks/usePriceLists";
import {
  type AddPriceOverrideFormValues,
  addPriceOverrideFormSchema,
} from "../schemas/price-list.schema";

export function PriceListDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const addPriceDrawer = useDisclosure();
  const [selectedProductOption, setSelectedProductOption] = useState<ComboboxOption | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const debouncedProductSearch = useDebouncedValue(productSearch.trim(), 250);
  const selectedProductId = selectedProductOption?.value ?? "";

  const detailQuery = usePriceListDetail(id);
  const productsQuery = useProductsList(
    { q: debouncedProductSearch || undefined, limit: DEFAULT_PAGE_SIZE },
    addPriceDrawer.isOpen,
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
    if (addPriceDrawer.isOpen) {
      setSelectedProductOption(null);
      setProductSearch("");
      form.reset({ priceSetId: "", currencyCode: ADMIN_DEFAULTS.currencyCode, amount: 0 });
    }
  }, [addPriceDrawer.isOpen, form]);

  const priceList = detailQuery.data?.price_list;

  async function onAddPrice(vals: AddPriceOverrideFormValues) {
    await addPriceMutation.mutateAsync([
      {
        priceSetId: vals.priceSetId,
        currencyCode: vals.currencyCode.toLowerCase(),
        amount: vals.amount,
      },
    ]);
    addPriceDrawer.close();
  }

  function handleDelete() {
    if (!priceList) {
      return;
    }

    void confirm({
      title: "Delete Price List",
      description: `Delete "${priceList.title}" and all its configured price overrides? This cannot be undone.`,
      confirmLabel: "Delete Price List",
      onConfirm: async () => {
        await deleteMutation.mutateAsync();
        navigate("/price-lists");
      },
    });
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
            <Button onClick={addPriceDrawer.open}>
              <Plus className="h-4 w-4" />
              Add Variant Price
            </Button>
            <Button variant="danger" disabled={deleteMutation.isPending} onClick={handleDelete}>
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
        open={addPriceDrawer.isOpen}
        onClose={addPriceDrawer.close}
        title="Add Variant Price to Price List"
        footer={
          <>
            <Button variant="secondary" onClick={addPriceDrawer.close}>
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
