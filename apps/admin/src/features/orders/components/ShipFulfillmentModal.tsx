import { zodResolver } from "@hookform/resolvers/zod";
import type { FulfillmentDTO } from "@zay/types";
import { Button, DialogModal, Field, Input } from "@zay/ui";
import { useForm } from "react-hook-form";
import { type ShipFulfillmentFormValues, shipFulfillmentFormSchema } from "../schemas/order-schema";

export function ShipFulfillmentModal({
  fulfillment,
  onClose,
  isPending,
  onConfirm,
}: {
  fulfillment: FulfillmentDTO | null;
  onClose: () => void;
  isPending: boolean;
  onConfirm: (trackingNumber?: string) => Promise<void>;
}) {
  if (!fulfillment) {
    return null;
  }

  return (
    <ShipFulfillmentModalContent
      key={fulfillment.id}
      fulfillment={fulfillment}
      onClose={onClose}
      isPending={isPending}
      onConfirm={onConfirm}
    />
  );
}

function ShipFulfillmentModalContent({
  fulfillment,
  onClose,
  isPending,
  onConfirm,
}: {
  fulfillment: FulfillmentDTO;
  onClose: () => void;
  isPending: boolean;
  onConfirm: (trackingNumber?: string) => Promise<void>;
}) {
  const form = useForm<ShipFulfillmentFormValues>({
    resolver: zodResolver(shipFulfillmentFormSchema),
    defaultValues: { trackingNumber: fulfillment.trackingNumber ?? "" },
  });

  const handleSubmit = async (values: ShipFulfillmentFormValues) => {
    await onConfirm(values.trackingNumber?.trim() || undefined);
    onClose();
  };

  return (
    <DialogModal open onClose={onClose} ariaLabel="Mark Shipment as Shipped">
      <div className="border-b border-slate-100 px-6 py-5">
        <h2 className="text-base font-semibold text-slate-900">Mark Shipment as Shipped</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Enter or update the carrier tracking number.
        </p>
      </div>

      <form
        id="ship-fulfillment-form"
        onSubmit={form.handleSubmit(handleSubmit)}
        className="px-6 py-5"
        noValidate
      >
        <Field
          label="Tracking Number"
          hint="Optional — leave blank to keep existing reference"
          error={form.formState.errors.trackingNumber?.message}
        >
          <Input {...form.register("trackingNumber")} placeholder="e.g. DHL-99887766" />
        </Field>
      </form>

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="ship-fulfillment-form" disabled={isPending}>
          {isPending ? "Saving..." : "Ship"}
        </Button>
      </div>
    </DialogModal>
  );
}
