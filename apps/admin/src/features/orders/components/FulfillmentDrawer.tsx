import type { OrderItemDTO } from "@zay/types";
import { Button, Drawer, Field, Input, Select } from "@zay/ui";
import { useEffect, useState } from "react";
import { useOrderStockLocations } from "../hooks/useOrders";

export function FulfillmentDrawer({
  open,
  onClose,
  unfulfilledItems,
  isPending,
  onCreateShipment,
}: {
  open: boolean;
  onClose: () => void;
  unfulfilledItems: OrderItemDTO[];
  isPending: boolean;
  onCreateShipment: (payload: {
    locationId: string | null;
    items: Array<{ orderItemId: string; quantity: number }>;
  }) => Promise<void>;
}) {
  const [locationId, setLocationId] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  const { data: locData } = useOrderStockLocations(open);

  useEffect(() => {
    if (!open) {
      return;
    }

    const initial: Record<string, number> = {};

    for (const item of unfulfilledItems) {
      initial[item.id] = item.quantity - item.fulfilledQuantity;
    }

    setQuantities(initial);
    setLocationId("");
  }, [open, unfulfilledItems]);

  const locationOptions = [
    { value: "", label: "Default Warehouse" },
    ...(locData?.stock_locations ?? []).map((loc) => ({
      value: loc.id,
      label: loc.name,
    })),
  ];

  const selectedItems = Object.entries(quantities)
    .filter(([, qty]) => qty > 0)
    .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));

  async function handleSubmit() {
    if (selectedItems.length === 0) {
      return;
    }

    await onCreateShipment({
      locationId: locationId || null,
      items: selectedItems,
    });
    onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Create Fulfillment Shipment"
      description="Choose a warehouse and quantities to ship."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={isPending || selectedItems.length === 0}
            onClick={() => void handleSubmit()}
          >
            {isPending ? "Shipping..." : "Create Shipment"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Stock Location">
          <Select value={locationId} onValueChange={setLocationId} options={locationOptions} />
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
                <div>
                  <p className="font-medium text-slate-900">{item.title}</p>
                  <p className="text-slate-500">Remaining: {remaining}</p>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={remaining}
                  value={quantities[item.id] ?? 0}
                  onChange={(e) =>
                    setQuantities((prev) => ({
                      ...prev,
                      [item.id]: Math.min(
                        remaining,
                        Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                      ),
                    }))
                  }
                  className="w-20 text-center"
                />
              </div>
            );
          })}
        </div>
      </div>
    </Drawer>
  );
}
