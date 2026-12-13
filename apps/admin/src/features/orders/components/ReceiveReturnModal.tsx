import type { OrderReturnDTO, StockLocationDTO } from "@zay/types";
import { Button, Checkbox, DialogModal, Field, Select, SelectItem } from "@zay/ui";
import { useEffect, useState } from "react";

function isDamagedReason(reason: string | null | undefined): boolean {
  if (!reason) {
    return false;
  }

  return /damage|defect|broken|faulty/i.test(reason);
}

export function ReceiveReturnModal({
  orderReturn,
  locations,
  defaultLocationId,
  onClose,
  isPending,
  onConfirm,
}: {
  orderReturn: OrderReturnDTO | null;
  locations: StockLocationDTO[];
  defaultLocationId?: string | null;
  onClose: () => void;
  isPending: boolean;
  onConfirm: (payload: { restock: boolean; locationId?: string }) => Promise<void>;
}) {
  const [restock, setRestock] = useState(true);
  const [locationId, setLocationId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderReturn) {
      return;
    }

    setRestock(!isDamagedReason(orderReturn.reason));
    setLocationId(defaultLocationId ?? locations[0]?.id ?? "");
    setError(null);
  }, [orderReturn, defaultLocationId, locations]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (restock && !locationId) {
      setError("Select a warehouse location to restock items into.");
      return;
    }

    setError(null);
    await onConfirm({
      restock,
      locationId: restock ? locationId : undefined,
    });
    onClose();
  }

  const getSubmitLabel = () => {
    if (isPending) {
      return "Saving...";
    }

    return restock ? "Receive & Restock" : "Mark Received";
  };

  return (
    <DialogModal open={Boolean(orderReturn)} onClose={onClose} ariaLabel="Receive Returned Items">
      <div className="border-b border-slate-100 px-6 py-5">
        <h3 className="text-base font-semibold text-slate-900">Receive Return</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Confirm the returned parcel arrived and choose whether to restock sellable items.
        </p>
      </div>

      <form id="receive-return-form" onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
        <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3.5 text-xs">
          <Checkbox
            id="receive-return-restock"
            checked={restock}
            onCheckedChange={(checked) => {
              setRestock(Boolean(checked));
              setError(null);
            }}
          />
          <label htmlFor="receive-return-restock" className="cursor-pointer space-y-0.5">
            <span className="block font-semibold text-slate-900">
              Restock items back into inventory
            </span>
            <span className="block text-slate-500">
              Uncheck if the returned items are damaged or unsellable.
            </span>
          </label>
        </div>

        {restock && (
          <Field label="Warehouse Location" required error={error ?? undefined}>
            <Select
              value={locationId}
              onValueChange={(value) => {
                setLocationId(String(value ?? ""));
                setError(null);
              }}
              placeholder="Select warehouse"
            >
              {locations.map((loc) => (
                <SelectItem key={loc.id} value={loc.id}>
                  {loc.name}
                </SelectItem>
              ))}
            </Select>
          </Field>
        )}

        {!restock && error && <p className="text-xs font-medium text-rose-600">{error}</p>}
      </form>

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="receive-return-form" disabled={isPending}>
          {getSubmitLabel()}
        </Button>
      </div>
    </DialogModal>
  );
}
