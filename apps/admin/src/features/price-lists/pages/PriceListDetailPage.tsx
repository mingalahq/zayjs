import { zodResolver } from "@hookform/resolvers/zod";
import {
  IconPlayerPause as Pause,
  IconPlayerPlay as Play,
  IconPlus as Plus,
  IconTrash as Trash2,
} from "@tabler/icons-react";
import { PermissionGate } from "@/shared/rbac";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import {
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
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router-dom";
import { useProductDetail, useProductsList } from "@/features/products/hooks/useProducts";
import { AuditLogSection } from "@/shared/components/AuditLogSection";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { CurrencyCombobox } from "@/shared/components/CurrencyCountryPickers";
import {
  NotFoundState,
  PriceListDetailLoading,
  QueryErrorState,
} from "@/shared/components/QueryState";
import { ActionsMenu } from "@/shared/components/ActionsMenu";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { ROUTES } from "@/shared/constants/routes";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatMinorAmount } from "@/shared/lib/format";
import { usePriceListDetail, usePriceListDetailActions } from "../hooks/usePriceLists";
import {
  buildAddPriceOverridePayload,
  buildVariantPriceSetOptions,
} from "../lib/price-list-mappers";
import {
  type AddPriceOverrideFormValues,
  addPriceOverrideFormSchema,
} from "../schemas/price-list-schema";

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

  const openAddPriceDrawer = () => {
    setSelectedProductOption(null);
    setProductSearch("");
    form.reset({ priceSetId: "", currencyCode: ADMIN_DEFAULTS.currencyCode, amount: 0 });
    addPriceDrawer.open();
  };

  const priceList = detailQuery.data?.price_list;

  const handleAddPrice = async (values: AddPriceOverrideFormValues) => {
    await addPriceMutation.mutateAsync(buildAddPriceOverridePayload(values));
    addPriceDrawer.close();
  };

  const handleDelete = () => {
    if (!priceList) {
      return;
    }

    void confirm({
      title: "Delete Price List",
      description: `Delete "${priceList.title}" and all its configured price overrides? This cannot be undone.`,
      confirmLabel: "Delete",
      onConfirm: async () => {
        await deleteMutation.mutateAsync();
        navigate(ROUTES.priceLists);
      },
    });
  };

  if (detailQuery.isLoading) {
    return <PriceListDetailLoading />;
  }

  if (detailQuery.error) {
    return <QueryErrorState error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />;
  }

  if (!priceList) {
    return <NotFoundState label="Price list not found." />;
  }

  const variantOptions = buildVariantPriceSetOptions(
    selectedProductQuery.data?.product.variants ?? [],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <h1 className="break-words text-2xl font-semibold text-slate-900">{priceList.title}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={priceList.status} />
              <span className="text-xs capitalize text-slate-500">{priceList.type}</span>
            </div>
          </div>
          {priceList.description && (
            <p className="mt-1.5 text-xs text-slate-500">{priceList.description}</p>
          )}
        </div>
        <PermissionGate permission="products:write">
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={openAddPriceDrawer}>
              <Plus className="h-4 w-4" />
              Add
            </Button>
            <ActionsMenu
              ariaLabel={`Actions for price list ${priceList.title}`}
              groups={[
                [
                  {
                    disabled: updateStatusMutation.isPending,
                    label: priceList.status === "active" ? "Deactivate" : "Activate",
                    icon:
                      priceList.status === "active" ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      ),
                    onSelect: () =>
                      updateStatusMutation.mutate(
                        priceList.status === "active" ? "draft" : "active",
                      ),
                  },
                ],
                [
                  {
                    disabled: deleteMutation.isPending,
                    destructive: true,
                    label: "Delete",
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    onSelect: handleDelete,
                  },
                ],
              ]}
            />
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
              <div
                key={pr.id}
                className="flex flex-col gap-1.5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <p className="min-w-0 break-all font-mono text-xs text-slate-500">
                  {pr.priceSetId}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    {pr.currencyCode.toUpperCase()}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900">
                    {formatMinorAmount(pr.amount, pr.currencyCode)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <AuditLogSection
        resourceType="price_list"
        resourceId={priceList.id}
        title="Change History"
        emptyMessage="No changes recorded for this price list yet."
      />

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
              {addPriceMutation.isPending ? "Adding..." : "Add"}
            </Button>
          </>
        }
      >
        <form
          id="add-price-override-form"
          onSubmit={form.handleSubmit(handleAddPrice)}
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
