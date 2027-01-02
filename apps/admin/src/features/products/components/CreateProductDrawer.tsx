import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Drawer, Field, Input, Select, Textarea } from "@zay/ui";
import { useState } from "react";
import {
  type Control,
  Controller,
  type FieldErrors,
  type UseFormRegister,
  type UseFormSetValue,
  useForm,
} from "react-hook-form";
import { type ActiveCurrency, useActiveCurrencies } from "../hooks/useActiveCurrencies";
import { useCreateProduct, useProductFormOptions } from "../hooks/useProducts";
import {
  buildCollectionOptions,
  buildCreateProductPayload,
  DEFAULT_PRODUCT_VALUES,
  extractPriceFieldErrors,
} from "../lib/product-mappers";
import { type CreateProductFormValues, createProductFormSchema } from "../schemas/product-schema";
import { CheckboxOptionList, type ChecklistOption } from "./CheckboxOptionList";
import { CurrencyPriceFields } from "./CurrencyPriceFields";
import { ProductThumbnailField } from "./ProductThumbnailField";

type CreateProductStepId = 1 | 2 | 3;

interface CreateProductStepConfig {
  id: CreateProductStepId;
  label: string;
  fields: ReadonlyArray<keyof CreateProductFormValues>;
}

const CREATE_PRODUCT_STEPS: readonly CreateProductStepConfig[] = [
  {
    id: 1,
    label: "1. Details & Media",
    fields: ["title", "subtitle", "description", "thumbnail"],
  },
  {
    id: 2,
    label: "2. Organize",
    fields: ["status", "collectionId", "categoryIds", "salesChannelIds"],
  },
  {
    id: 3,
    label: "3. Variant & Prices",
    fields: ["variantTitle", "sku", "prices"],
  },
];

const STATUS_OPTIONS = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Draft" },
];

function resolveFirstErrorStep(
  formErrors: FieldErrors<CreateProductFormValues>,
): CreateProductStepId | null {
  for (const stepConfig of CREATE_PRODUCT_STEPS) {
    if (stepConfig.fields.some((fieldName) => Boolean(formErrors[fieldName]))) {
      return stepConfig.id;
    }
  }

  return null;
}

function getNextStepId(currentStep: CreateProductStepId): CreateProductStepId {
  if (currentStep === 1) {
    return 2;
  }

  return 3;
}

function ProductDetailsStep({
  disabled,
  control,
  errors,
  register,
}: {
  disabled: boolean;
  control: Control<CreateProductFormValues>;
  errors: FieldErrors<CreateProductFormValues>;
  register: UseFormRegister<CreateProductFormValues>;
}) {
  return (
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
            disabled={disabled}
            value={field.value ?? ""}
            error={errors.thumbnail?.message}
            onChange={field.onChange}
          />
        )}
      />
    </>
  );
}

function ProductOrganizeStep({
  control,
  collectionOptions,
  categoryOptions,
  channelOptions,
  selectedCategoryIds,
  selectedChannelIds,
  onCategoriesChange,
  onChannelsChange,
}: {
  control: Control<CreateProductFormValues>;
  collectionOptions: ReadonlyArray<{ value: string; label: string }>;
  categoryOptions: readonly ChecklistOption[];
  channelOptions: readonly ChecklistOption[];
  selectedCategoryIds: readonly string[];
  selectedChannelIds: readonly string[];
  onCategoriesChange: (nextIds: string[]) => void;
  onChannelsChange: (nextIds: string[]) => void;
}) {
  return (
    <>
      <Field label="Status">
        <Controller
          control={control}
          name="status"
          render={({ field }) => (
            <Select
              value={field.value}
              onValueChange={(nextStatus) => field.onChange(nextStatus)}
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
              options={[...collectionOptions]}
            />
          )}
        />
      </Field>
      <Field label="Categories">
        <CheckboxOptionList
          emptyMessage="No categories created yet."
          options={categoryOptions}
          selectedIds={selectedCategoryIds}
          onChange={onCategoriesChange}
        />
      </Field>
      <Field label="Sales Channels" hint="Leave empty to auto-link Default Web Storefront.">
        <CheckboxOptionList
          emptyMessage="No sales channels configured."
          options={channelOptions}
          selectedIds={selectedChannelIds}
          onChange={onChannelsChange}
        />
      </Field>
    </>
  );
}

function ProductPricingStep({
  currencies,
  prices,
  errors,
  register,
  setValue,
}: {
  currencies: ActiveCurrency[];
  prices: Record<string, string | undefined>;
  errors: FieldErrors<CreateProductFormValues>;
  register: UseFormRegister<CreateProductFormValues>;
  setValue: UseFormSetValue<CreateProductFormValues>;
}) {
  return (
    <>
      <Field label="Initial Variant Title" required error={errors.variantTitle?.message}>
        <Input {...register("variantTitle")} />
      </Field>
      <Field label="SKU">
        <Input {...register("sku")} placeholder="e.g. SHIRT-M" />
      </Field>
      <CurrencyPriceFields
        currencies={currencies}
        values={prices}
        errors={extractPriceFieldErrors(errors.prices)}
        onChange={(currencyCode, nextValue) =>
          setValue(`prices.${currencyCode}`, nextValue, { shouldDirty: true, shouldValidate: true })
        }
      />
    </>
  );
}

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
  const [step, setStep] = useState<CreateProductStepId>(1);
  const createMutation = useCreateProduct();
  const { collectionsQuery, categoriesQuery, channelsQuery } = useProductFormOptions(open);
  const { currencies } = useActiveCurrencies();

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
    defaultValues: DEFAULT_PRODUCT_VALUES,
  });

  const handleNextStep = async () => {
    const currentStepConfig = CREATE_PRODUCT_STEPS.find((item) => item.id === step);
    if (currentStepConfig && currentStepConfig.id === 1) {
      const isStepValid = await trigger([...currentStepConfig.fields]);
      if (!isStepValid) {
        return;
      }
    }

    setStep(getNextStepId(step));
  };

  const handleCreate = async (values: CreateProductFormValues) => {
    const result = await createMutation.mutateAsync(buildCreateProductPayload(values));
    onClose();
    onCreated(result.product.id);
  };

  const handleInvalidSubmit = (formErrors: FieldErrors<CreateProductFormValues>) => {
    const errorStep = resolveFirstErrorStep(formErrors);
    if (errorStep !== null) {
      setStep(errorStep);
    }
  };

  const collectionOptions = buildCollectionOptions(collectionsQuery.data?.collections ?? []);
  const categoryOptions: ChecklistOption[] = (categoriesQuery.data?.product_categories ?? []).map(
    (category) => ({ id: category.id, label: category.name }),
  );
  const channelOptions: ChecklistOption[] = (channelsQuery.data?.sales_channels ?? []).map(
    (channel) => ({ id: channel.id, label: channel.name }),
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`Create Product (Step ${step} of ${CREATE_PRODUCT_STEPS.length})`}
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
        {CREATE_PRODUCT_STEPS.map((stepConfig) => (
          <button
            key={stepConfig.id}
            type="button"
            onClick={() => setStep(stepConfig.id)}
            className={`flex-1 cursor-pointer rounded-lg px-2 py-1.5 text-xs font-semibold leading-tight transition ${
              step === stepConfig.id
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-500 hover:text-slate-900"
            }`}
          >
            {stepConfig.label}
          </button>
        ))}
      </div>

      <form
        id="create-product-form"
        onSubmit={handleSubmit(handleCreate, handleInvalidSubmit)}
        className="space-y-4"
        noValidate
      >
        {step === 1 && (
          <ProductDetailsStep
            disabled={createMutation.isPending}
            control={control}
            errors={errors}
            register={register}
          />
        )}

        {step === 2 && (
          <ProductOrganizeStep
            control={control}
            collectionOptions={collectionOptions}
            categoryOptions={categoryOptions}
            channelOptions={channelOptions}
            selectedCategoryIds={watch("categoryIds")}
            selectedChannelIds={watch("salesChannelIds")}
            onCategoriesChange={(nextIds) => setValue("categoryIds", nextIds)}
            onChannelsChange={(nextIds) => setValue("salesChannelIds", nextIds)}
          />
        )}

        {step === 3 && (
          <ProductPricingStep
            currencies={currencies}
            prices={watch("prices")}
            errors={errors}
            register={register}
            setValue={setValue}
          />
        )}
      </form>
    </Drawer>
  );
}
