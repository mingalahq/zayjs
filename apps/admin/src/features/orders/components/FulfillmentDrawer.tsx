import { zodResolver } from "@hookform/resolvers/zod";
import type { OrderItemDTO } from "@zay/types";
import { Button, Drawer, Field, Input, Select } from "@zay/ui";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import {
  type CreateFulfillmentFormValues,
  createFulfillmentFormSchema,
} from "@/features/orders/schemas/order-schema";
import { useStoreSettings } from "@/features/settings/hooks/useStoreSettings";
import { useOrderStockLocations } from "../hooks/useOrders";

interface FulfillmentDrawerProps {
  open: boolean;
  isPending: boolean;
  unfulfilledItems: OrderItemDTO[];
  onClose: () => void;
  onCreateShipment: (payload: {
    locationId: string | null;
    items: Array<{ orderItemId: string; quantity: number }>;
  }) => Promise<void>;
}

export function FulfillmentDrawer(props: FulfillmentDrawerProps) {
  if (!props.open) {
    return null;
  }

  return <FulfillmentDrawerContent {...props} />;
}

function FulfillmentDrawerContent({
  open,
  isPending,
  unfulfilledItems,
  onClose,
  onCreateShipment,
}: FulfillmentDrawerProps) {
  const { data: locData } = useOrderStockLocations(true);
  const { data: storeData } = useStoreSettings({ enabled: true });

  const locations = locData?.stock_locations ?? [];
  const defaultLocationId = useMemo(() => {
    const configuredId = storeData?.store.defaultLocationId ?? null;

    if (configuredId && locations.some((loc) => loc.id === configuredId)) {
      return configuredId;
    }

    return configuredId ?? locations[0]?.id ?? "";
  }, [locations, storeData?.store.defaultLocationId]);

  const initialQuantities = useMemo(() => {
    const initial: Record<string, number> = {};
    for (const item of unfulfilledItems) {
      initial[item.id] = item.quantity - item.fulfilledQuantity;
    }
    return initial;
  }, [unfulfilledItems]);

  const {
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateFulfillmentFormValues>({
    resolver: zodResolver(createFulfillmentFormSchema),
    defaultValues: {
      locationId: defaultLocationId,
      quantities: initialQuantities,
    },
    values: {
      locationId: defaultLocationId,
      quantities: initialQuantities,
    },
    resetOptions: { keepDirtyValues: true },
  });

  const locationId = watch("locationId");
  const quantities = watch("quantities");

  const locationOptions = locations.map((loc) => ({
    value: loc.id,
    label: loc.name,
  }));

  const selectedItems = Object.entries(quantities)
    .filter(([, qty]) => qty > 0)
    .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));

  const handleCreate = async (values: CreateFulfillmentFormValues) => {
    const items = Object.entries(values.quantities)
      .filter(([, qty]) => qty > 0)
      .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));

    await onCreateShipment({
      locationId: values.locationId || null,
      items,
    });
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Create Fulfillment Shipment"
      description="Choose a location and quantities to ship."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="create-fulfillment-form"
            disabled={isPending || selectedItems.length === 0}
          >
            {isPending ? "Shipping..." : "Ship"}
          </Button>
        </>
      }
    >
      <form
        id="create-fulfillment-form"
        onSubmit={handleSubmit(handleCreate)}
        className="space-y-4"
        noValidate
      >
        <Field label="Location">
          <Select
            value={locationId}
            onValueChange={(value) => setValue("locationId", String(value ?? ""))}
            options={locationOptions}
            placeholder="Select location..."
          />
        </Field>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-700">Items to Ship</p>
          {unfulfilledItems.map((item) => {
            const remaining = item.quantity - item.fulfilledQuantity;
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="break-words font-medium text-slate-900">{item.title}</p>
                  <p className="text-slate-500">Remaining: {remaining}</p>
                </div>
                <Input
                  type="number"
                  aria-label={`Quantity to ship for ${item.title}`}
                  min={0}
                  max={remaining}
                  value={quantities[item.id] ?? 0}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    const nextQty = Number.isFinite(parsed)
                      ? Math.min(remaining, Math.max(0, parsed))
                      : 0;
                    setValue(
                      "quantities",
                      {
                        ...quantities,
                        [item.id]: nextQty,
                      },
                      { shouldValidate: true },
                    );
                  }}
                  className="w-20 shrink-0 text-center"
                />
              </div>
            );
          })}
        </div>

        {typeof errors.quantities?.message === "string" && (
          <p role="alert" className="text-xs font-medium text-rose-600">
            {errors.quantities.message}
          </p>
        )}
      </form>
    </Drawer>
  );
}
