import { zodResolver } from "@hookform/resolvers/zod";
import type { ProductDTO, ProductStatus, ProductVariantDTO } from "@zay/types";
import { Button, Drawer, Field, Input, Select, Textarea } from "@zay/ui";
import { useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { extractVariantPrices } from "../api/products-api";
import { buildPricesPayload, useActiveCurrencies } from "../hooks/useActiveCurrencies";
import {
  type AddVariantFormValues,
  addVariantFormSchema,
  type EditProductFormValues,
  editProductFormSchema,
  type VariantPricesFormValues,
  variantPricesFormSchema,
} from "../schemas/product-schema";
import { CurrencyPriceFields } from "./CurrencyPriceFields";
import { ProductThumbnailField } from "./ProductThumbnailField";

const PRODUCT_STATUS_OPTIONS = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
  { value: "proposed", label: "Proposed" },
  { value: "rejected", label: "Rejected" },
];

interface EditProductDrawerProps {
  open: boolean;
  onClose: () => void;
  product: ProductDTO;
  isPending: boolean;
  onSave: (payload: {
    title: string;
    subtitle: string | null;
    description: string | null;
    thumbnail: string | null;
    status: ProductStatus;
  }) => Promise<void>;
}

export function EditProductDrawer(props: EditProductDrawerProps) {
  if (!props.open) {
    return null;
  }

  return <EditProductDrawerContent key={props.product.id} {...props} />;
}

function EditProductDrawerContent({
  open,
  onClose,
  product,
  isPending,
  onSave,
}: EditProductDrawerProps) {
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<EditProductFormValues>({
    resolver: zodResolver(editProductFormSchema),
    defaultValues: {
      title: product.title,
      subtitle: product.subtitle ?? "",
      description: product.description ?? "",
      thumbnail: product.thumbnail ?? "",
      status: product.status,
    },
  });

  const handleSave = async (values: EditProductFormValues) => {
    await onSave({
      title: values.title,
      subtitle: values.subtitle || null,
      description: values.description || null,
      thumbnail: values.thumbnail || null,
      status: values.status,
    });
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Edit Product"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-product-form" disabled={isPending}>
            {isPending ? "Saving..." : "Save"}
          </Button>
        </>
      }
    >
      <form
        id="edit-product-form"
        onSubmit={handleSubmit(handleSave)}
        className="space-y-4"
        noValidate
      >
        <Field label="Title" required error={errors.title?.message}>
          <Input {...register("title")} />
        </Field>
        <Field label="Subtitle">
          <Input {...register("subtitle")} />
        </Field>
        <Field label="Status">
          <Controller
            control={control}
            name="status"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={(v) => field.onChange(v)}
                options={PRODUCT_STATUS_OPTIONS}
              />
            )}
          />
        </Field>
        <Field label="Description" htmlFor="edit-product-description">
          <Textarea id="edit-product-description" rows={4} {...register("description")} />
        </Field>
        <Controller
          control={control}
          name="thumbnail"
          render={({ field }) => (
            <ProductThumbnailField
              value={field.value ?? ""}
              onChange={field.onChange}
              error={errors.thumbnail?.message}
              disabled={isPending}
            />
          )}
        />
      </form>
    </Drawer>
  );
}

interface AddVariantDrawerProps {
  open: boolean;
  onClose: () => void;
  isPending: boolean;
  onCreate: (payload: {
    title: string;
    sku: string | null;
    prices: Array<{ currencyCode: string; amount: number }>;
  }) => Promise<void>;
}

export function AddVariantDrawer(props: AddVariantDrawerProps) {
  if (!props.open) {
    return null;
  }

  return <AddVariantDrawerContent {...props} />;
}

function AddVariantDrawerContent({ open, onClose, isPending, onCreate }: AddVariantDrawerProps) {
  const { currencies } = useActiveCurrencies();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<AddVariantFormValues>({
    resolver: zodResolver(addVariantFormSchema),
    defaultValues: { title: "", sku: "", prices: {} },
  });

  const handleCreate = async (values: AddVariantFormValues) => {
    await onCreate({
      title: values.title,
      sku: values.sku || null,
      prices: buildPricesPayload(values.prices),
    });
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Add Variant"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="add-variant-form" disabled={isPending}>
            {isPending ? "Saving..." : "Save"}
          </Button>
        </>
      }
    >
      <form
        id="add-variant-form"
        onSubmit={handleSubmit(handleCreate)}
        className="space-y-4"
        noValidate
      >
        <Field label="Variant Title" required error={errors.title?.message}>
          <Input {...register("title")} placeholder="e.g. Navy / XL" />
        </Field>
        <Field label="SKU">
          <Input {...register("sku")} />
        </Field>
        <CurrencyPriceFields
          currencies={currencies}
          values={watch("prices")}
          errors={Object.fromEntries(
            Object.entries(errors.prices ?? {}).map(([code, err]) => [code, err?.message]),
          )}
          onChange={(code, nextValue) =>
            setValue(`prices.${code}`, nextValue, { shouldDirty: true, shouldValidate: true })
          }
        />
      </form>
    </Drawer>
  );
}

interface VariantPricesDrawerProps {
  variant: ProductVariantDTO | null;
  onClose: () => void;
  isPending: boolean;
  onSavePrices: (
    variantId: string,
    prices: Array<{ currencyCode: string; amount: number }>,
  ) => Promise<void>;
}

export function VariantPricesDrawer(props: VariantPricesDrawerProps) {
  if (!props.variant) {
    return null;
  }

  return <VariantPricesDrawerContent key={props.variant.id} {...props} variant={props.variant} />;
}

function VariantPricesDrawerContent({
  variant,
  onClose,
  isPending,
  onSavePrices,
}: Omit<VariantPricesDrawerProps, "variant"> & { variant: ProductVariantDTO }) {
  const existingVariantPrices = useMemo(
    () => extractVariantPrices(variant).filter((p) => !p.priceListId),
    [variant],
  );
  const existingCurrencyCodes = useMemo(
    () => existingVariantPrices.map((p) => p.currencyCode),
    [existingVariantPrices],
  );
  const { currencies } = useActiveCurrencies(existingCurrencyCodes);

  const initialPrices = useMemo(() => {
    const initial: Record<string, string> = {};
    for (const p of existingVariantPrices) {
      initial[p.currencyCode.toLowerCase()] = String(p.amount);
    }
    return initial;
  }, [existingVariantPrices]);

  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<VariantPricesFormValues>({
    resolver: zodResolver(variantPricesFormSchema),
    defaultValues: { prices: initialPrices },
  });

  const handleSave = async (values: VariantPricesFormValues) => {
    await onSavePrices(variant.id, buildPricesPayload(values.prices));
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Edit Prices — ${variant.title}`}
      description="Update prices across your store and region currencies."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="variant-prices-form" disabled={isPending}>
            {isPending ? "Saving..." : "Save"}
          </Button>
        </>
      }
    >
      <form
        id="variant-prices-form"
        onSubmit={handleSubmit(handleSave)}
        className="space-y-4"
        noValidate
      >
        <CurrencyPriceFields
          currencies={currencies}
          values={watch("prices")}
          errors={Object.fromEntries(
            Object.entries(errors.prices ?? {}).map(([code, err]) => [code, err?.message]),
          )}
          onChange={(code, nextValue) =>
            setValue(`prices.${code}`, nextValue, { shouldDirty: true, shouldValidate: true })
          }
        />
      </form>
    </Drawer>
  );
}
