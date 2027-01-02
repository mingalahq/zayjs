import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Checkbox, Drawer, Field, Input, Select, Textarea } from "@zay/ui";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { buildPricesPayload, useActiveCurrencies } from "../hooks/useActiveCurrencies";
import { useCreateProduct, useProductFormOptions } from "../hooks/useProducts";
import { type CreateProductFormValues, createProductFormSchema } from "../schemas/product-schema";
import { CurrencyPriceFields } from "./CurrencyPriceFields";
import { ProductThumbnailField } from "./ProductThumbnailField";

const STATUS_OPTIONS = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
];

interface CreateProductDrawerProps {
  open: boolean;
  onClose: () => void;
  onCreated: (productId: string) => void;
}

export function CreateProductDrawer(props: CreateProductDrawerProps) {
  if (!props.open) {
    return null;
  }

  return <CreateProductDrawerContent {...props} />;
}

function CreateProductDrawerContent({ open, onClose, onCreated }: CreateProductDrawerProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const createMutation = useCreateProduct();

  const { collectionsQuery, channelsQuery } = useProductFormOptions(open);
  const { currencies } = useActiveCurrencies();
  const collectionsData = collectionsQuery.data;
  const channelsData = channelsQuery.data;

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    trigger,
    formState: { errors },
  } = useForm<CreateProductFormValues>({
    resolver: zodResolver(createProductFormSchema),
    defaultValues: {
      title: "",
      subtitle: "",
      description: "",
      thumbnail: "",
      status: "published",
      collectionId: "",
      salesChannelIds: [],
      variantTitle: "Default / M",
      sku: "",
      prices: {},
    },
  });

  const handleNextStep = async () => {
    if (step === 1) {
      const ok = await trigger(["title", "subtitle", "description", "thumbnail"]);

      if (!ok) {
        return;
      }
    }

    setStep((prev) => (prev < 3 ? ((prev + 1) as 1 | 2 | 3) : prev));
  };

  const handleCreate = async (values: CreateProductFormValues) => {
    const result = await createMutation.mutateAsync({
      title: values.title,
      subtitle: values.subtitle || null,
      description: values.description || null,
      thumbnail: values.thumbnail || null,
      status: values.status,
      autoCreateInventory: true,
      collectionId: values.collectionId || null,
      salesChannelIds: values.salesChannelIds,
      variants: [
        {
          title: values.variantTitle,
          sku: values.sku || null,
          prices: buildPricesPayload(values.prices),
        },
      ],
    });
    onClose();
    onCreated(result.product.id);
  };

  const selectedChannels = watch("salesChannelIds");
  const collectionOptions = [
    { value: "", label: "None" },
    ...(collectionsData?.collections ?? []).map((col) => ({
      value: col.id,
      label: col.title,
    })),
  ];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`Create Product (Step ${step} of 3)`}
      description="Add product details, channels, and pricing."
      width="max-w-xl"
      footer={
        <>
          {step === 1 && (
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          )}
          {step < 3 ? (
            <Button onClick={() => void handleNextStep()}>Continue</Button>
          ) : (
            <Button type="submit" form="create-product-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Save"}
            </Button>
          )}
        </>
      }
    >
      <div className="mb-5 flex gap-2">
        {([1, 2, 3] as const).map((n) => {
          const stepLabels: Record<1 | 2 | 3, string> = {
            1: "1. Details & Media",
            2: "2. Organize",
            3: "3. Variant & Prices",
          };

          return (
            <button
              key={n}
              type="button"
              onClick={() => setStep(n)}
              className={`flex-1 cursor-pointer rounded-lg px-2 py-1.5 text-xs font-semibold leading-tight transition ${
                step === n
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-500 hover:text-slate-900"
              }`}
            >
              {stepLabels[n]}
            </button>
          );
        })}
      </div>

      <form
        id="create-product-form"
        onSubmit={handleSubmit(handleCreate, (formErrors) => {
          if (formErrors.title || formErrors.thumbnail) {
            setStep(1);
          }
        })}
        className="space-y-4"
        noValidate
      >
        {step === 1 && (
          <>
            <Field label="Title" required error={errors.title?.message}>
              <Input {...register("title")} placeholder="e.g. Linen Overshirt" />
            </Field>
            <Field label="Subtitle">
              <Input {...register("subtitle")} placeholder="e.g. Breathable summer weave" />
            </Field>
            <Field label="Description" htmlFor="create-product-description">
              <Textarea
                id="create-product-description"
                rows={3}
                {...register("description")}
                placeholder="Write product details..."
              />
            </Field>
            <Controller
              control={control}
              name="thumbnail"
              render={({ field }) => (
                <ProductThumbnailField
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  error={errors.thumbnail?.message}
                  disabled={createMutation.isPending}
                />
              )}
            />
          </>
        )}

        {step === 2 && (
          <>
            <Field label="Status">
              <Controller
                control={control}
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
            <Field label="Collection">
              <Controller
                control={control}
                name="collectionId"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ""}
                    onValueChange={field.onChange}
                    options={collectionOptions}
                  />
                )}
              />
            </Field>
            <Field label="Sales Channels" hint="Leave empty to auto-link Default Web Storefront.">
              <div className="space-y-2 pt-1">
                {(channelsData?.sales_channels ?? []).map((sc) => {
                  const checked = selectedChannels.includes(sc.id);
                  return (
                    <div key={sc.id} className="rounded-xl bg-slate-50 px-3 py-2">
                      <Checkbox
                        checked={checked}
                        label={<span className="font-medium">{sc.name}</span>}
                        onCheckedChange={(next) =>
                          setValue(
                            "salesChannelIds",
                            next
                              ? [...selectedChannels, sc.id]
                              : selectedChannels.filter((id) => id !== sc.id),
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </Field>
          </>
        )}

        {step === 3 && (
          <>
            <Field label="Initial Variant Title" required error={errors.variantTitle?.message}>
              <Input {...register("variantTitle")} />
            </Field>
            <Field label="SKU">
              <Input {...register("sku")} placeholder="e.g. SHIRT-M" />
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
          </>
        )}
      </form>
    </Drawer>
  );
}
