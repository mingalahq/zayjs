import { zodResolver } from "@hookform/resolvers/zod";
import type { OrderReturnDTO, StockLocationDTO } from "@zay/types";
import { Button, Checkbox, DialogModal, Field, Select, SelectItem } from "@zay/ui";
import { useForm } from "react-hook-form";
import {
  type ReceiveReturnFormValues,
  receiveReturnFormSchema,
} from "@/features/orders/schemas/order-schema";
import { useStoreSettings } from "@/features/settings/hooks/useStoreSettings";

function isDamagedReason(reason: string | null | undefined): boolean {
  if (!reason) {
    return false;
  }

  return /damage|defect|broken|faulty/i.test(reason);
}

interface ReceiveReturnModalProps {
  orderReturn: OrderReturnDTO | null;
  locations: StockLocationDTO[];
  defaultLocationId?: string | null;
  onClose: () => void;
  isPending: boolean;
  onConfirm: (payload: { restock: boolean; locationId?: string }) => Promise<void>;
}

export function ReceiveReturnModal(props: ReceiveReturnModalProps) {
  if (!props.orderReturn) {
    return null;
  }

  return (
    <ReceiveReturnModalContent
      key={props.orderReturn.id}
      {...props}
      orderReturn={props.orderReturn}
    />
  );
}

function ReceiveReturnModalContent({
  orderReturn,
  locations,
  defaultLocationId,
  onClose,
  isPending,
  onConfirm,
}: Omit<ReceiveReturnModalProps, "orderReturn"> & { orderReturn: OrderReturnDTO }) {
  const { data: storeData } = useStoreSettings({ enabled: true });
  const fallbackLocationId =
    defaultLocationId ?? storeData?.store.defaultLocationId ?? locations[0]?.id ?? "";

  const {
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<ReceiveReturnFormValues>({
    resolver: zodResolver(receiveReturnFormSchema),
    defaultValues: {
      restock: !isDamagedReason(orderReturn.reason),
      locationId: fallbackLocationId,
    },
    values: {
      restock: !isDamagedReason(orderReturn.reason),
      locationId: fallbackLocationId,
    },
    resetOptions: { keepDirtyValues: true },
  });

  const restock = watch("restock");
  const locationId = watch("locationId");

  const handleReceive = async (values: ReceiveReturnFormValues) => {
    await onConfirm({
      restock: values.restock,
      locationId: values.restock ? values.locationId : undefined,
    });
    onClose();
  };

  return (
    <DialogModal open onClose={onClose} ariaLabel="Receive Returned Items">
      <div className="border-b border-slate-100 px-6 py-5">
        <h2 className="text-base font-semibold text-slate-900">Receive Return</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Confirm the returned parcel arrived and choose whether to restock sellable items.
        </p>
      </div>

      <form
        id="receive-return-form"
        onSubmit={handleSubmit(handleReceive)}
        className="space-y-4 px-6 py-5"
        noValidate
      >
        <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3.5 text-xs">
          <Checkbox
            id="receive-return-restock"
            checked={restock}
            onCheckedChange={(checked) => {
              setValue("restock", Boolean(checked), { shouldValidate: true });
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
          <Field label="Location" required error={errors.locationId?.message}>
            <Select
              value={locationId}
              onValueChange={(value) => {
                setValue("locationId", String(value ?? ""), { shouldValidate: true });
              }}
              placeholder="Select location"
            >
              {locations.map((loc) => (
                <SelectItem key={loc.id} value={loc.id}>
                  {loc.name}
                </SelectItem>
              ))}
            </Select>
          </Field>
        )}
      </form>

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="receive-return-form" disabled={isPending}>
          {isPending ? "Saving..." : "Receive"}
        </Button>
      </div>
    </DialogModal>
  );
}
