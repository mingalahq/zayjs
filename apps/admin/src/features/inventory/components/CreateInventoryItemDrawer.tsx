import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Checkbox, Combobox, type ComboboxOption, Drawer, Field, Input } from "@zay/ui";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useProductsList } from "@/features/products/hooks/useProducts";
import { DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import {
  type CreateInventoryItemFormValues,
  createInventoryItemFormSchema,
} from "../schemas/inventory.schema";

export interface CreateInventoryItemDrawerProps {
  open: boolean;
  onClose: () => void;
  existingSkus: Set<string>;
  isPending: boolean;
  onSubmit: (values: CreateInventoryItemFormValues) => Promise<void>;
}

export function CreateInventoryItemDrawer({
  open,
  onClose,
  existingSkus,
  isPending,
  onSubmit,
}: CreateInventoryItemDrawerProps) {
  const [variantSearch, setVariantSearch] = useState("");
  const debouncedVariantSearch = useDebouncedValue(variantSearch.trim(), 250);
  const [selectedVariantOption, setSelectedVariantOption] = useState<ComboboxOption | null>(null);

  const productsQuery = useProductsList(
    { q: debouncedVariantSearch || undefined, limit: DEFAULT_PAGE_SIZE },
    open,
  );

  const variantRecords = useMemo(() => {
    const map = new Map<
      string,
      { variantId: string; title: string; sku: string; alreadyTracked: boolean }
    >();

    for (const product of productsQuery.data?.products ?? []) {
      for (const variant of product.variants) {
        const sku = variant.sku?.trim() ?? "";
        const alreadyTracked = sku.length > 0 && existingSkus.has(sku.toLowerCase());
        map.set(variant.id, {
          variantId: variant.id,
          title: `${product.title} (${variant.title})`,
          sku,
          alreadyTracked,
        });
      }
    }

    return map;
  }, [productsQuery.data, existingSkus]);

  const variantOptions = useMemo(
    () =>
      Array.from(variantRecords.values()).map((entry) => ({
        value: entry.variantId,
        label: entry.sku ? `${entry.title}` : `${entry.title} (no SKU)`,
        disabled: entry.alreadyTracked,
      })),
    [variantRecords],
  );

  const form = useForm<CreateInventoryItemFormValues>({
    resolver: zodResolver(createInventoryItemFormSchema),
    defaultValues: { variantId: "", title: "", sku: "", requiresShipping: true },
  });

  useEffect(() => {
    if (open) {
      form.reset({ variantId: "", title: "", sku: "", requiresShipping: true });
      setVariantSearch("");
      setSelectedVariantOption(null);
    }
  }, [open, form]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Add Inventory Item"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-inv-item-form" disabled={isPending}>
            {isPending ? "Creating..." : "Create Item"}
          </Button>
        </>
      }
    >
      <form
        id="create-inv-item-form"
        onSubmit={form.handleSubmit(onSubmit)}
        className="space-y-4"
        noValidate
      >
        <Field
          label="Product Variant"
          hint="Select a product variant to auto-fill Title and SKU and link stock automatically, or leave empty for a standalone item."
        >
          <Controller
            control={form.control}
            name="variantId"
            render={({ field }) => (
              <Combobox
                aria-label="Product Variant"
                filterMode="server"
                options={variantOptions}
                selectedOption={selectedVariantOption}
                loading={productsQuery.isFetching}
                onInputValueChange={setVariantSearch}
                value={field.value || null}
                onValueChange={(nextVariantId) => {
                  field.onChange(nextVariantId ?? "");

                  if (!nextVariantId) {
                    setSelectedVariantOption(null);
                    return;
                  }

                  const matchedOption =
                    variantOptions.find((opt) => opt.value === nextVariantId) ?? null;
                  setSelectedVariantOption(matchedOption);
                  const selected = variantRecords.get(nextVariantId);

                  if (selected) {
                    form.setValue("title", selected.title, { shouldDirty: true });

                    if (selected.sku) {
                      form.setValue("sku", selected.sku, { shouldDirty: true });
                    }
                  }
                }}
                placeholder="Search product variants by title or SKU..."
                emptyMessage="No matching product variants."
              />
            )}
          />
        </Field>
        <Field label="Title" error={form.formState.errors.title?.message}>
          <Input {...form.register("title")} placeholder="e.g. Heavyweight Tee — Black / L" />
        </Field>
        <Field label="SKU">
          <Input {...form.register("sku")} placeholder="TEE-BLK-L" />
        </Field>
        <Controller
          control={form.control}
          name="requiresShipping"
          render={({ field }) => (
            <Checkbox
              checked={field.value}
              onCheckedChange={field.onChange}
              label="Requires physical shipping"
            />
          )}
        />
      </form>
    </Drawer>
  );
}
