import { zodResolver } from "@hookform/resolvers/zod";
import { IconMinus as Minus, IconPlus as Plus } from "@tabler/icons-react";
import type { InventoryItemDTO } from "@zay/types";
import { Button, Drawer, Field, IconButton, Input, Select } from "@zay/ui";
import { Controller, useForm } from "react-hook-form";
import { ALL_OPTION_VALUE } from "@/shared/constants/filters";
import { PermissionGate } from "@/shared/rbac";
import { getAvailabilityTone } from "../lib/inventory-utils";
import { type StockLevelFormValues, stockLevelFormSchema } from "../schemas/inventory-schema";

interface EditStockLevelDrawerProps {
  isSaving: boolean;
  item: InventoryItemDTO | null;
  locationMap: ReadonlyMap<string, string>;
  locationOptions: ReadonlyArray<{ value: string; label: string }>;
  onClose: () => void;
  onAdjustStock: (payload: { itemId: string; locationId: string; delta: number }) => void;
  onSaveLevel: (payload: { itemId: string } & StockLevelFormValues) => Promise<void>;
}

export function EditStockLevelDrawer(props: EditStockLevelDrawerProps) {
  if (!props.item) {
    return null;
  }

  return <EditStockLevelDrawerContent key={props.item.id} {...props} item={props.item} />;
}

function EditStockLevelDrawerContent({
  isSaving,
  item,
  locationMap,
  locationOptions,
  onClose,
  onAdjustStock,
  onSaveLevel,
}: Omit<EditStockLevelDrawerProps, "item"> & { item: InventoryItemDTO }) {
  const form = useForm<StockLevelFormValues>({
    resolver: zodResolver(stockLevelFormSchema),
    defaultValues: {
      locationId: ALL_OPTION_VALUE,
      stockedQuantity: 0,
      incomingQuantity: 0,
    },
  });

  const watchedLocationId = form.watch("locationId");
  const isAllLocationsSelected = !watchedLocationId || watchedLocationId === ALL_OPTION_VALUE;
  const selectedLocationLevel = isAllLocationsSelected
    ? null
    : (item.levels.find((level) => level.locationId === watchedLocationId) ?? null);

  const drawerLocationOptions = [
    { value: ALL_OPTION_VALUE, label: "All locations" },
    ...locationOptions,
  ];

  const handleSelectLocation = (nextLocationId: string) => {
    form.setValue("locationId", nextLocationId);

    if (nextLocationId === ALL_OPTION_VALUE) {
      form.setValue("stockedQuantity", 0);
      form.setValue("incomingQuantity", 0);
      return;
    }

    const existingLevel = item.levels.find((level) => level.locationId === nextLocationId);
    form.setValue("stockedQuantity", existingLevel?.stockedQuantity ?? 0);
    form.setValue("incomingQuantity", existingLevel?.incomingQuantity ?? 0);
  };

  const handleSubmit = async (values: StockLevelFormValues) => {
    if (!values.locationId || values.locationId === ALL_OPTION_VALUE) {
      return;
    }

    await onSaveLevel({ itemId: item.id, ...values });
    onClose();
  };

  const renderAllLocationsList = () => {
    if (item.levels.length === 0) {
      return (
        <p className="text-xs text-slate-500">
          Select a specific location above to assign stock to this item.
        </p>
      );
    }

    return (
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {item.levels.map((level) => (
          <div
            key={level.id}
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
          >
            <button
              type="button"
              onClick={() => handleSelectLocation(level.locationId)}
              className="min-w-0 flex-1 cursor-pointer text-left transition-opacity hover:opacity-75"
            >
              <p className="truncate font-medium text-slate-900">
                {locationMap.get(level.locationId) ?? level.locationId.slice(0, 8)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {level.reservedQuantity > 0 ? `${level.reservedQuantity} reserved · ` : ""}
                {level.incomingQuantity > 0 ? `+${level.incomingQuantity} incoming` : "No incoming"}
              </p>
            </button>
            <div className="inline-flex items-center gap-1.5 tabular-nums">
              <PermissionGate permission="inventory:write">
                <IconButton
                  variant="secondary"
                  size="xs"
                  title="Decrease by 1"
                  aria-label="Decrease stock by 1"
                  onClick={() =>
                    onAdjustStock({
                      itemId: item.id,
                      locationId: level.locationId,
                      delta: -1,
                    })
                  }
                  className="h-6 w-6 rounded-md"
                >
                  <Minus className="h-3 w-3" />
                </IconButton>
              </PermissionGate>
              <span
                className={`min-w-12 text-center font-semibold ${getAvailabilityTone(level.availableQuantity)}`}
              >
                {level.availableQuantity} / {level.stockedQuantity}
              </span>
              <PermissionGate permission="inventory:write">
                <IconButton
                  variant="secondary"
                  size="xs"
                  title="Increase by 5"
                  aria-label="Increase stock by 5"
                  onClick={() =>
                    onAdjustStock({
                      itemId: item.id,
                      locationId: level.locationId,
                      delta: 5,
                    })
                  }
                  className="h-6 w-6 rounded-md"
                >
                  <Plus className="h-3 w-3" />
                </IconButton>
              </PermissionGate>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Edit Stock Level"
      description={`Item: ${item.title ?? item.sku ?? item.id}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {isAllLocationsSelected ? "Close" : "Cancel"}
          </Button>
          {!isAllLocationsSelected && (
            <Button type="submit" form="stock-level-form" disabled={isSaving}>
              {isSaving ? "Saving..." : "Save"}
            </Button>
          )}
        </>
      }
    >
      <form
        id="stock-level-form"
        onSubmit={form.handleSubmit(handleSubmit)}
        className="space-y-4"
        noValidate
      >
        <Field label="Location" required error={form.formState.errors.locationId?.message}>
          <Controller
            control={form.control}
            name="locationId"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={handleSelectLocation}
                options={drawerLocationOptions}
                placeholder="Select location..."
              />
            )}
          />
        </Field>

        {isAllLocationsSelected ? (
          renderAllLocationsList()
        ) : (
          <>
            {selectedLocationLevel && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs tabular-nums">
                <div className="space-y-0.5">
                  <p className="font-medium text-slate-700">
                    Available:{" "}
                    <span
                      className={`font-semibold ${getAvailabilityTone(selectedLocationLevel.availableQuantity)}`}
                    >
                      {selectedLocationLevel.availableQuantity}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Reserved: {selectedLocationLevel.reservedQuantity}
                  </p>
                </div>
                <PermissionGate permission="inventory:write">
                  <div className="inline-flex items-center gap-1.5">
                    <IconButton
                      variant="secondary"
                      size="xs"
                      title="Decrease by 1"
                      aria-label="Decrease stock by 1"
                      onClick={() => {
                        const nextStocked = Math.max(0, selectedLocationLevel.stockedQuantity - 1);
                        form.setValue("stockedQuantity", nextStocked);
                        onAdjustStock({
                          itemId: item.id,
                          locationId: selectedLocationLevel.locationId,
                          delta: -1,
                        });
                      }}
                      className="h-7 w-7 rounded-md"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton
                      variant="secondary"
                      size="xs"
                      title="Increase by 5"
                      aria-label="Increase stock by 5"
                      onClick={() => {
                        form.setValue("stockedQuantity", selectedLocationLevel.stockedQuantity + 5);
                        onAdjustStock({
                          itemId: item.id,
                          locationId: selectedLocationLevel.locationId,
                          delta: 5,
                        });
                      }}
                      className="h-7 w-7 rounded-md"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </PermissionGate>
              </div>
            )}

            <Field
              label="Stocked Quantity"
              hint="Physical units currently at this location."
              error={form.formState.errors.stockedQuantity?.message}
            >
              <Input type="number" min={0} {...form.register("stockedQuantity")} />
            </Field>
            <Field
              label="Incoming Quantity"
              hint="Units ordered or in transit; not included in available stock until received."
              error={form.formState.errors.incomingQuantity?.message}
            >
              <Input type="number" min={0} {...form.register("incomingQuantity")} />
            </Field>
          </>
        )}
      </form>
    </Drawer>
  );
}
